// Accounts: Google (ID-token sign-in) and e-mail + password. An account is only a way back to the same user row:
// everyone starts as an anonymous user with a token; signing up attaches an identity to that user (so nothing they
// recorded is lost), and signing in on another device hands that device a new token for the account's user.
import { randomBytes, scryptSync, timingSafeEqual, createHash, createPublicKey, verify as cverify } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const fail = (code, message, status) => ({ ok: false, code, message, status });
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export const hashPassword = (pw) => { const salt = randomBytes(16); return `s1:${salt.toString('base64')}:${scryptSync(pw, salt, 32).toString('base64')}`; };
export const checkPassword = (pw, stored) => {
  const [v, salt, hash] = String(stored || '').split(':'); if (v !== 's1' || !salt || !hash) return false;
  const a = scryptSync(pw, Buffer.from(salt, 'base64'), 32), b = Buffer.from(hash, 'base64'); return a.length === b.length && timingSafeEqual(a, b);
};

export class Auth {
  constructor({ db, engine, cfg, fetchImpl = fetch }) { Object.assign(this, { db, engine, cfg, fetch: fetchImpl }); }
  config() { return { google: this.cfg.googleClientId || null, apple: this.cfg.appleClientId || null }; }

  // who ends up holding the account: the current anonymous user if it has no account yet, otherwise a fresh user
  _attachTarget(currentUserId) {
    const has = currentUserId && this.db.prepare('SELECT 1 FROM identities WHERE user_id=?').get(currentUserId);
    return has || !currentUserId ? null : currentUserId;
  }
  _newSession(userId) {
    const token = randomBytes(24).toString('base64url');
    this.db.prepare('INSERT INTO sessions(token_hash,user_id,created_ms) VALUES(?,?,?)').run(sha(token), userId, this.engine.now()); return token;
  }
  _finish(userId, current, extra = {}) {
    const same = userId === current; const out = { ok: true, id: userId, ...extra };
    if (!same) out.token = this._newSession(userId);
    this.engine.touch(); return out;
  }
  _link(provider, subject, email, secret, currentUserId, profile = {}) {
    let uid = this._attachTarget(currentUserId); let created = false;
    if (!uid) { const nu = this.engine.createUser({ name: profile.name || null }); uid = nu.id; created = true; }
    this.db.prepare('INSERT INTO identities(provider,subject,user_id,email,secret,created_ms) VALUES(?,?,?,?,?,?)').run(provider, subject, uid, email, secret, this.engine.now());
    const u = this.engine.user(uid); if (profile.name && !u.name) this.db.prepare('UPDATE users SET name=? WHERE id=?').run(String(profile.name).trim().slice(0, 30), uid);
    return { uid, created };
  }

  // mode: 'signup' (a name is asked for, an existing e-mail is told so) or 'login' (an unknown e-mail is told so); without a mode it does either, as it always did
  emailAuth(currentUserId, { email, password, name, mode }) {
    email = String(email || '').trim().toLowerCase(); password = String(password || ''); name = String(name || '').trim().slice(0, 30);
    if (mode === 'signup' && name.length < 2) return fail('bad_name', 'איך לקרוא לכם? כתבו שם או כינוי של לפחות שתי אותיות.');
    if (!EMAIL.test(email) || email.length > 200) return fail('bad_email', 'כתבו כתובת אימייל תקינה.');
    if (password.length < 8) return fail('weak_password', 'הסיסמה צריכה להיות לפחות 8 תווים.');
    if (password.length > 200) return fail('weak_password', 'הסיסמה ארוכה מדי.');
    const row = this.db.prepare("SELECT * FROM identities WHERE provider='email' AND subject=?").get(email);
    if (row) {
      if (!checkPassword(password, row.secret)) return fail('wrong_password', mode === 'signup' ? 'האימייל הזה כבר רשום. עברו להתחברות עם הסיסמה שלכם.' : 'האימייל או הסיסמה לא נכונים.', 401);
      return this._finish(row.user_id, currentUserId, { created: false });
    }
    if (mode === 'login') return fail('no_account', 'לא מצאנו חשבון עם האימייל הזה. אפשר להירשם.', 404);
    const { uid } = this._link('email', email, email, hashPassword(password), currentUserId, { name });
    return this._finish(uid, currentUserId, { created: true });
  }

  async verifyGoogle(credential) {
    if (!this.cfg.googleClientId) return null;
    const r = await this.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { signal: AbortSignal.timeout(6000) }).catch(() => null);
    if (!r || !r.ok) return null; const t = await r.json().catch(() => null); if (!t) return null;
    const okIss = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com';
    if (!okIss || t.aud !== this.cfg.googleClientId || !t.sub) return null;
    if (Number(t.exp) * 1000 < Date.now() - 60000) return null;
    if (String(t.email_verified) !== 'true') return null;
    return { sub: String(t.sub), email: String(t.email || '').toLowerCase(), name: t.given_name || t.name || '' };
  }
  async googleAuth(currentUserId, { credential }) {
    if (!this.cfg.googleClientId) return fail('google_off', 'ההתחברות עם Google עדיין לא מוגדרת.', 400);
    if (typeof credential !== 'string' || credential.length < 20 || credential.length > 4000) return fail('bad_token', 'ההתחברות עם Google לא הצליחה.', 400);
    const g = await this.verifyGoogle(credential); if (!g) return fail('bad_token', 'ההתחברות עם Google לא הצליחה. נסו שוב.', 401);
    const row = this.db.prepare("SELECT * FROM identities WHERE provider='google' AND subject=?").get(g.sub);
    if (row) return this._finish(row.user_id, currentUserId, { created: false });
    const { uid } = this._link('google', g.sub, g.email, null, currentUserId, { name: g.name });
    return this._finish(uid, currentUserId, { created: true });
  }

  // Sign in with Apple: the app hands us Apple's identity token (an RS256 JWT); we check the signature against Apple's published keys.
  async _appleKeys() {
    if (this._ak && Date.now() - this._ak.at < 3600000) return this._ak.keys;
    const r = await this.fetch('https://appleid.apple.com/auth/keys', { signal: AbortSignal.timeout(6000) }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null; if (!j?.keys) return this._ak?.keys || [];
    this._ak = { at: Date.now(), keys: j.keys }; return j.keys;
  }
  async verifyApple(identityToken) {
    const parts = String(identityToken).split('.'); if (parts.length !== 3) return null;
    let head, body; try { head = JSON.parse(Buffer.from(parts[0], 'base64url').toString()); body = JSON.parse(Buffer.from(parts[1], 'base64url').toString()); } catch { return null; }
    if (head.alg !== 'RS256' || !head.kid) return null;
    const jwk = (await this._appleKeys()).find((k) => k.kid === head.kid); if (!jwk) return null;
    let ok = false; try { ok = cverify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url')); } catch { return null; }
    if (!ok || body.iss !== 'https://appleid.apple.com' || body.aud !== this.cfg.appleClientId || !body.sub) return null;
    if (Number(body.exp) * 1000 < Date.now() - 60000) return null;
    return { sub: String(body.sub), email: String(body.email || '').toLowerCase() };
  }
  async appleAuth(currentUserId, { identityToken, name }) {
    if (typeof identityToken !== 'string' || identityToken.length < 50 || identityToken.length > 6000) return fail('bad_token', 'ההתחברות עם Apple לא הצליחה.', 400);
    const a = await this.verifyApple(identityToken); if (!a) return fail('bad_token', 'ההתחברות עם Apple לא הצליחה. נסו שוב.', 401);
    const row = this.db.prepare("SELECT * FROM identities WHERE provider='apple' AND subject=?").get(a.sub);
    if (row) return this._finish(row.user_id, currentUserId, { created: false });
    const { uid } = this._link('apple', a.sub, a.email, null, currentUserId, { name: String(name || '').slice(0, 30) });
    return this._finish(uid, currentUserId, { created: true });
  }
  logout(token) { if (token) this.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token)); return { ok: true }; }
}
