import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { make } from './helpers.js';
import { Auth } from '../server/auth.js';

test('block hides comments both ways, report is stored once', async () => {
  const env = make(); const { engine } = env;
  const a = engine.createUser({ name: 'A' }), b = engine.createUser({ name: 'B' });
  assert.ok((await engine.addQuestionComment(a.id, 'שלום עולם')).ok); assert.ok((await engine.addQuestionComment(b.id, 'היי לכולם')).ok);
  assert.equal(engine.questionComments(a.id).items.length, 2);
  assert.ok(engine.block(a.id, b.id).ok);
  assert.deepEqual(engine.questionComments(a.id).items.map((c) => c.user.id), [a.id]);
  assert.deepEqual(engine.questionComments(b.id).items.map((c) => c.user.id), [b.id]);   // and they cannot see ours either
  assert.deepEqual(engine.snapshot(a.id).me.blocked, [b.id]);
  assert.ok(engine.block(a.id, b.id, false).ok); assert.equal(engine.questionComments(a.id).items.length, 2);
  assert.equal(engine.block(a.id, a.id).ok, false);
  assert.ok(engine.reportUser(a.id, { targetId: b.id, kind: 'comment', ref: '1', reason: 'x' }).ok);
  assert.ok(engine.reportUser(a.id, { targetId: b.id, kind: 'comment', ref: '1', reason: 'x' }).duplicate);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM ugc_reports').get().n, 1);
});

test('deleting an account removes identity, content and files', async () => {
  const env = make(); const { engine, db } = env;
  const u = engine.createUser({ name: 'דנה', city: 'חיפה' });
  db.prepare("INSERT INTO identities(provider,subject,user_id,email,created_ms) VALUES('email','d@x.co',?,?,1)").run(u.id, 'd@x.co');
  const dir = join(env.cfg.dataDir, 'audio'); mkdirSync(dir, { recursive: true }); const f = join(dir, 'r_aa.webm'); writeFileSync(f, 'x');
  db.prepare("INSERT INTO recordings(id,user_id,title,duration_ms,file,created_ms) VALUES('r_aa',?,'כותרת',1000,?,1)").run(u.id, f);
  assert.ok((await engine.addQuestionComment(u.id, 'תגובה קצרה')).ok);
  assert.ok(engine.deleteAccount(u.id).ok);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM identities WHERE user_id=?').get(u.id).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM question_comments WHERE user_id=?').get(u.id).n, 0);
  assert.equal(db.prepare("SELECT status, title, file FROM recordings WHERE id='r_aa'").get().status, 'removed');
  assert.equal(existsSync(f), false);
  assert.equal(engine.userByToken(u.token), null);   // the old token no longer works
  assert.notEqual(engine.user(u.id).name, 'דנה');
});

test('Sign in with Apple verifies the signature, audience and expiry', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const fetchImpl = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });
  const env = make(); const { engine } = env; const auth = new Auth({ db: env.db, engine, cfg: { ...env.cfg, appleClientId: 'app.kol.voice' }, fetchImpl });
  const mk = (over = {}, key = privateKey) => {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1' })).toString('base64url');
    const b = Buffer.from(JSON.stringify({ iss: 'https://appleid.apple.com', aud: 'app.kol.voice', sub: 'apple-sub-1', email: 'me@privaterelay.appleid.com', exp: Math.floor(Date.now() / 1000) + 600, ...over })).toString('base64url');
    return `${h}.${b}.${sign('RSA-SHA256', Buffer.from(`${h}.${b}`), key).toString('base64url')}`;
  };
  const s = engine.createUser();
  assert.equal((await auth.appleAuth(s.id, { identityToken: mk({ aud: 'other.app' }) })).ok, false);
  assert.equal((await auth.appleAuth(s.id, { identityToken: mk({ exp: 1 }) })).ok, false);
  assert.equal((await auth.appleAuth(s.id, { identityToken: mk({}, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey) })).ok, false);
  assert.equal((await auth.appleAuth(s.id, { identityToken: 'nope' })).ok, false);
  const ok = await auth.appleAuth(s.id, { identityToken: mk(), name: 'דנה' }); assert.equal(ok.ok, true); assert.equal(ok.id, s.id);   // attaches to the anonymous user
  assert.equal(engine.snapshot(s.id).me.account.provider, 'apple');
  const other = engine.createUser(); const back = await auth.appleAuth(other.id, { identityToken: mk() });
  assert.equal(back.ok, true); assert.equal(back.id, s.id); assert.ok(back.token);                                                      // a second device gets the account
  assert.equal(auth.config().apple, 'app.kol.voice');
});
