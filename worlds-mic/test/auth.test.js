import test from 'node:test';
import assert from 'node:assert/strict';
import { make } from './helpers.js';
import { Auth, hashPassword, checkPassword } from '../server/auth.js';

const mk = (cfg = {}, fetchImpl) => { const env = make(); return { env, auth: new Auth({ db: env.db, engine: env.engine, cfg: { googleClientId: 'cid.apps.googleusercontent.com', ...cfg }, fetchImpl }) }; };

test('passwords are stored salted and checked in constant time', () => {
  const h = hashPassword('correct horse'); assert.ok(h.startsWith('s1:')); assert.notEqual(h, hashPassword('correct horse'));
  assert.equal(checkPassword('correct horse', h), true); assert.equal(checkPassword('wrong horse!', h), false); assert.equal(checkPassword('x', 'garbage'), false);
});

test('e-mail: the first use creates the account on the current anonymous user, a second device signs in with a new token', () => {
  const { env, auth } = mk(); const { engine } = env;
  const a = engine.createUser(); engine.setProfile(a.id, { name: 'דנה', city: 'חיפה' });
  assert.equal(auth.emailAuth(a.id, { email: 'bad', password: 'longenough1' }).code, 'bad_email');
  assert.equal(auth.emailAuth(a.id, { email: 'dana@example.com', password: 'short' }).code, 'weak_password');
  const first = auth.emailAuth(a.id, { email: ' Dana@Example.com ', password: 'longenough1' });
  assert.deepEqual([first.ok, first.created, first.id, first.token], [true, true, a.id, undefined]);   // same user, keeps its token and profile
  assert.deepEqual(engine.snapshot(a.id).me.account, { provider: 'email', email: 'dana@example.com' });
  const other = engine.createUser();                                                                 // a fresh device
  assert.equal(auth.emailAuth(other.id, { email: 'dana@example.com', password: 'nope-nope-1' }).code, 'wrong_password');
  const back = auth.emailAuth(other.id, { email: 'DANA@example.com', password: 'longenough1' });
  assert.equal(back.ok, true); assert.equal(back.created, false); assert.equal(back.id, a.id); assert.ok(back.token);
  assert.equal(engine.userByToken(back.token).id, a.id);                                              // the new token resolves to the account's user
  assert.equal(engine.userByToken(a.token).id, a.id);                                                 // the old one still works
  auth.logout(back.token); assert.equal(engine.userByToken(back.token), null);
});

test('a user who already has an account gets a separate user when they sign up with another e-mail', () => {
  const { env, auth } = mk(); const { engine } = env; const a = engine.createUser();
  auth.emailAuth(a.id, { email: 'one@example.com', password: 'longenough1' });
  const r = auth.emailAuth(a.id, { email: 'two@example.com', password: 'longenough1' });
  assert.equal(r.created, true); assert.notEqual(r.id, a.id); assert.ok(r.token);
});

test('sign-up asks for a name and sets it; sign-in on an unknown e-mail says so; an e-mail that is taken says so', () => {
  const { env, auth } = mk(); const { engine } = env; const a = engine.createUser();
  assert.equal(auth.emailAuth(a.id, { email: 'dana@example.com', password: 'longenough1', name: 'ד', mode: 'signup' }).code, 'bad_name');
  const r = auth.emailAuth(a.id, { email: 'dana@example.com', password: 'longenough1', name: ' דנה ', mode: 'signup' });
  assert.deepEqual([r.ok, r.created, r.id], [true, true, a.id]);
  assert.equal(engine.snapshot(a.id).me.name, 'דנה'); assert.equal(engine.snapshot(a.id).me.hasProfile, true);   // the name from the sign-up is the profile
  const b = engine.createUser();
  const taken = auth.emailAuth(b.id, { email: 'dana@example.com', password: 'other-pass-9', name: 'מישהו', mode: 'signup' });
  assert.deepEqual([taken.ok, taken.code, taken.status], [false, 'wrong_password', 401]); assert.match(taken.message, /כבר רשום/);
  const none = auth.emailAuth(b.id, { email: 'nobody@example.com', password: 'longenough1', mode: 'login' });
  assert.deepEqual([none.ok, none.code, none.status], [false, 'no_account', 404]);
  assert.equal(auth.emailAuth(b.id, { email: 'dana@example.com', password: 'longenough1', mode: 'login' }).ok, true);
});

test('Google: the id token must be ours, verified and unexpired; a known Google account signs in, a new one is created with its first name', async () => {
  const claims = { iss: 'https://accounts.google.com', aud: 'cid.apps.googleusercontent.com', sub: 'g-123', email: 'noa@gmail.com', email_verified: 'true', given_name: 'נועה', exp: String(Math.floor(Date.now() / 1000) + 3600) };
  let reply = claims;
  const fetchImpl = async () => ({ ok: !!reply, json: async () => reply });
  const { env, auth } = mk({}, fetchImpl); const { engine } = env; const tok = 'x'.repeat(40);
  assert.equal((await auth.googleAuth(null, { credential: 'short' })).code, 'bad_token');
  for (const bad of [{ ...claims, aud: 'someone-else' }, { ...claims, email_verified: 'false' }, { ...claims, iss: 'evil.com' }, { ...claims, exp: String(Math.floor(Date.now() / 1000) - 7200) }, null]) { reply = bad; assert.equal((await auth.googleAuth(null, { credential: tok })).code, 'bad_token'); }
  reply = claims; const anon = engine.createUser();
  const first = await auth.googleAuth(anon.id, { credential: tok }); assert.deepEqual([first.ok, first.created, first.id], [true, true, anon.id]);
  assert.equal(engine.user(anon.id).name, 'נועה');
  const again = await auth.googleAuth(engine.createUser().id, { credential: tok }); assert.equal(again.id, anon.id); assert.ok(again.token);
  assert.equal((await mk({ googleClientId: '' }).auth.googleAuth(null, { credential: tok })).code, 'google_off');
});
