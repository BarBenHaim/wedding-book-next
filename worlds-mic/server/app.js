// HTTP layer: JSON API + Server-Sent Events + static files + range-capable audio. No framework.
import http from 'node:http';
import { createReadStream, statSync, existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { Engine } from './engine.js';
import { makePayments, StripePayments } from './payments.js';
import { makeModeration } from './moderation.js';
import { PushNotifier } from './push.js';
import { Auth } from './auth.js';
import { seedDemo, startDemoDriver } from './demo.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.webm': 'audio/webm', '.m4a': 'audio/mp4', '.ico': 'image/x-icon' };
const AUDIO_OK = /^audio\/(webm|ogg|mp4|mpeg|mp3|wav|x-wav|aac|x-m4a|m4a)(;|$)/i;
const EXT = (m) => (/mp4|m4a|aac/.test(m) ? 'm4a' : /ogg/.test(m) ? 'ogg' : /mpeg|mp3/.test(m) ? 'mp3' : /wav/.test(m) ? 'wav' : 'webm');

function sniffAudio(buf) {
  if (buf.length < 12) return false;
  const h = buf.subarray(0, 4).toString('latin1');
  return buf.readUInt32BE(0) === 0x1a45dfa3 || buf.subarray(4, 8).toString('latin1') === 'ftyp' || h === 'OggS' || h === 'RIFF' || h.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(Object.assign(new Error('too_big'), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts))); req.on('error', reject);
  });
}
const json = (res, status, body) => { const s = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(s); };
const statusFor = (r) => (r.ok ? 200 : { need_profile: 403, banned: 403, not_found: 404, auction_closed: 409, outbid_now: 409, too_low: 409, already_leading: 409, card_declined: 402, payment_failed: 402, need_card: 402 }[r.code] || 400);

export async function createApp(overrides = {}, deps = {}) {
  const cfg = loadConfig(overrides);
  mkdirSync(join(cfg.dataDir, 'audio'), { recursive: true });
  const db = openDb(overrides.dbFile || join(cfg.dataDir, 'mic.db'));
  const clock = deps.clock || Date.now;
  const payments = deps.payments || makePayments(cfg, db, { clock });
  const moderation = deps.moderation || makeModeration(cfg);
  const notifier = deps.notifier === undefined ? new PushNotifier(db, cfg) : deps.notifier;
  const engine = new Engine({ db, cfg, payments, moderation, notifier, clock });
  const auth = new Auth({ db, engine, cfg, fetchImpl: deps.fetchImpl || fetch });
  if (cfg.demo) seedDemo(engine);

  // ---------- SSE ----------
  const conns = new Set(); let queued = false;
  const send = (c, ev, data) => c.res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
  const pushState = () => { queued = false; for (const c of conns) { try { send(c, 'state', engine.snapshot(c.userId)); } catch { /* closed */ } } };
  engine.on((e) => {
    if (e.type === 'changed' || e.type === 'stopped') { if (!queued) { queued = true; setTimeout(pushState, 120); } }
    if (e.type === 'user') for (const c of conns) if (c.userId === e.userId) { try { send(c, e.event, e.data); } catch { /* closed */ } }
  });
  const tickTimer = setInterval(() => { engine.tick(); }, cfg.tickMs);
  const hb = setInterval(() => { for (const c of conns) try { c.res.write(': hb\n\n'); } catch { /* closed */ } }, 15000);
  const stopDemo = cfg.demo && !deps.noDemoDriver ? startDemoDriver(engine) : () => {};
  await engine.tick();

  // ---------- helpers ----------
  const buckets = new Map();
  const limited = (uid, key, max, perMs) => { const k = uid + key; const now = Date.now(); const b = (buckets.get(k) || []).filter((t) => now - t < perMs); if (b.length >= max) { buckets.set(k, b); return true; } b.push(now); buckets.set(k, b); return false; };
  const authUser = (req, url) => { const t = req.headers['x-token'] || url.searchParams.get('token'); return engine.userByToken(t); };
  const adminOk = (req) => { const k = String(req.headers['x-admin-key'] || ''); if (!cfg.adminKey) return false; const a = Buffer.from(k), b = Buffer.from(cfg.adminKey); return a.length === b.length && timingSafeEqual(a, b); };

  async function api(req, res, url) {
    const path = url.pathname; const m = req.method;
    if (path === '/api/health') return json(res, 200, { ok: true, now: clock(), moderation: moderation.kind });
    if (path === '/api/time') return json(res, 200, { now: clock() });
    if (path === '/api/session' && m === 'POST') { const { id, token } = engine.createUser(); return json(res, 200, { id, token }); }
    if (path === '/api/auth/config') return json(res, 200, auth.config());
    if (path === '/api/push/key') return json(res, 200, { key: notifier?.publicKey || null });
    const speakerM = path.match(/^\/api\/speaker\/(u_[a-f0-9]+)$/);
    const u = authUser(req, url);
    if (speakerM) { const p = engine.speakerProfile(speakerM[1], u?.id); return p ? json(res, 200, p) : json(res, 404, { ok: false, message: 'הדובר לא נמצא' }); }
    if (path === '/api/state') return json(res, 200, engine.snapshot(u?.id || null));
    if (path === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      const c = { res, userId: u?.id || null }; conns.add(c); res.write('retry: 1500\n\n');
      send(c, 'state', engine.snapshot(c.userId)); req.on('close', () => conns.delete(c)); return;
    }
    if (path.startsWith('/api/admin/')) return admin(req, res, url);
    if (!u) return json(res, 401, { ok: false, code: 'no_session', message: 'נדרשת התחברות' });
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(m) && !path.startsWith('/api/recordings') && !path.startsWith('/api/me/avatar')
      ? JSON.parse((await readBody(req, 64 * 1024)).toString() || '{}') : {};
    const out = (r) => json(res, statusFor(r), r);
    if (path === '/api/me' && m === 'PUT') { const r = engine.setProfile(u.id, body); return out(r.ok ? { ok: true, state: engine.snapshot(u.id).me } : r); }
    if (path === '/api/me/avatar' && m === 'POST') {
      const buf = await readBody(req, 300 * 1024); if (!/^image\/(jpeg|png|webp)/.test(req.headers['content-type'] || '') ) return json(res, 400, { ok: false, message: 'תמונה בלבד' });
      writeFileSync(join(cfg.dataDir, 'audio', `avatar_${u.id}`), buf); db.prepare('UPDATE users SET has_photo=1 WHERE id=?').run(u.id); db.prepare("INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run('avatar_mime_' + u.id, req.headers['content-type']); engine.touch(); return json(res, 200, { ok: true });
    }
    if (path === '/api/card' && m === 'POST') return out(engine.setMockCard(u.id, body.preset));
    if (path === '/api/card/setup' && m === 'POST') {
      if (!(payments instanceof StripePayments)) return json(res, 400, { ok: false, message: 'מצב תשלום מדומה פעיל' });
      const s = await payments.createCustomerAndSetup(u.id); return json(res, 200, { ok: true, ...s });
    }
    if (path === '/api/card/confirm' && m === 'POST') {
      if (!(payments instanceof StripePayments)) return json(res, 400, { ok: false });
      const pm = await payments.paymentMethodFromSetup(String(body.setupIntentId || '')); if (!pm) return json(res, 400, { ok: false, message: 'הכרטיס לא אושר' });
      return out(engine.setStripeCard(u.id, pm));
    }
    if (path === '/api/me/notifications') {
      const rows = db.prepare('SELECT id,kind,title,body,slot_idx slotIdx,created_ms at,read FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 30').all(u.id);
      if (m === 'POST') { db.prepare('UPDATE notifications SET read=1 WHERE user_id=?').run(u.id); engine.touch(); }
      return json(res, 200, { ok: true, items: rows });
    }
    if (path === '/api/push/subscribe' && m === 'POST') return json(res, 200, { ok: !!notifier?.subscribe(u.id, body.subscription) });
    if (path === '/api/recordings' && m === 'POST') {
      if (limited(u.id, 'rec', 8, 10 * 60000)) return json(res, 429, { ok: false, message: 'יותר מדי הקלטות. נסו עוד כמה דקות.' });
      const mime = String(req.headers['content-type'] || ''); if (!AUDIO_OK.test(mime)) return json(res, 415, { ok: false, message: 'סוג קובץ לא נתמך' });
      const buf = await readBody(req, cfg.maxUploadBytes); if (!sniffAudio(buf)) return json(res, 400, { ok: false, message: 'הקובץ לא נראה כמו הקלטה' });
      const id = 'r_' + randomBytes(6).toString('hex'); const file = join(cfg.dataDir, 'audio', `${id}.${EXT(mime)}`);
      writeFileSync(file, buf);
      const p = url.searchParams;
      const r = engine.createRecording(u.id, { id, title: p.get('title'), kind: p.get('kind') || 'personal', questionId: p.get('questionId'), durationMs: Number(p.get('durationMs')), mime: mime.split(';')[0], file, sizeBytes: buf.length, hintTranscript: p.get('hint') || '', topics: (p.get('topics') || '').split(',').filter(Boolean), manualJoin: p.get('join') === 'manual' });
      return out(r);
    }
    const recM = path.match(/^\/api\/recordings\/(r_[a-f0-9]+)$/);
    if (recM && m === 'PATCH') return out(engine.retitleRecording(u.id, recM[1], body.title));
    if (recM && m === 'DELETE') return out(engine.removeRecording(u.id, recM[1]));
    if (path === '/api/bid' && m === 'POST') { if (limited(u.id, 'bid', 12, 10000)) return json(res, 429, { ok: false, message: 'לאט יותר' }); return out(await engine.placeBid(u.id, body)); }
    if (path === '/api/recent' && m === 'GET') return json(res, 200, { ok: true, items: engine.recentBroadcasts(u.id) });
    if (path === '/api/queue' && m === 'POST') return out(engine.joinFreeQueue(u.id, body.recordingId));
    if (path === '/api/queue' && m === 'DELETE') return out(engine.leaveFreeQueue(u.id));
    if (path === '/api/listen' && m === 'POST') return out(engine.heartbeat(u.id, Number(body.slotIdx)));
    if (path === '/api/react' && m === 'POST') { if (limited(u.id, 'react', 30, 10000)) return json(res, 429, { ok: false }); return out(engine.react(u.id, Number(body.slotIdx), body.type, body.on !== false)); }
    if (path === '/api/rate' && m === 'POST') return out(engine.rate(u.id, Number(body.slotIdx), body.stars));
    if (path === '/api/follow' && m === 'POST') return out(engine.follow(u.id, body.speakerId, body.on !== false, Number.isFinite(Number(body.slotIdx)) ? Number(body.slotIdx) : null));
    if (path === '/api/topics' && m === 'PUT') return out(engine.setTopics(u.id, body.topics));
    if (path === '/api/auth/email' && m === 'POST') { if (limited(u.id, 'auth', 10, 60000)) return json(res, 429, { ok: false, message: 'נסו שוב בעוד דקה.' }); const r = auth.emailAuth(u.id, body); return json(res, r.status || statusFor(r), r); }
    if (path === '/api/auth/google' && m === 'POST') { if (limited(u.id, 'auth', 10, 60000)) return json(res, 429, { ok: false, message: 'נסו שוב בעוד דקה.' }); const r = await auth.googleAuth(u.id, body); return json(res, r.status || statusFor(r), r); }
    if (path === '/api/auth/apple' && m === 'POST') { if (limited(u.id, 'auth', 10, 60000)) return json(res, 429, { ok: false, message: 'נסו שוב בעוד דקה.' }); const r = await auth.appleAuth(u.id, body); return json(res, r.ok ? 200 : (r.status || 400), r); }
    if (path === '/api/block' && m === 'GET') return json(res, 200, { ok: true, items: engine.blockedList(u.id) });
    if (path === '/api/block' && m === 'POST') return out(engine.block(u.id, String(body.userId || ''), body.on !== false));
    if (path === '/api/report/user' && m === 'POST') { if (limited(u.id, 'rep', 12, 60 * 60000)) return json(res, 429, { ok: false, message: 'יותר מדי דיווחים. נסו שוב מאוחר יותר.' }); return out(engine.reportUser(u.id, body)); }
    if (path === '/api/me' && m === 'DELETE') { if (body.confirm !== true) return json(res, 400, { ok: false, message: 'נדרש אישור' }); const r = engine.deleteAccount(u.id); for (const c of [...conns]) if (c.userId === u.id) { conns.delete(c); try { c.res.end(); } catch { /* closed */ } } return out(r); }
    if (path === '/api/auth/logout' && m === 'POST') return json(res, 200, auth.logout(req.headers['x-token']));
    if (path === '/api/question/comments' && m === 'GET') return out(engine.questionComments(u.id));
    if (path === '/api/question/comments' && m === 'POST') { if (limited(u.id, 'qc', 6, 60000)) return json(res, 429, { ok: false, message: 'לאט יותר' }); return out(await engine.addQuestionComment(u.id, body.text)); }
    const qcM = path.match(/^\/api\/question\/comments\/(\d+)$/); if (qcM && m === 'DELETE') return out(engine.deleteQuestionComment(u.id, qcM[1]));
    if (path === '/api/question/subscribe' && m === 'POST') return out(engine.toggleQuestionSub(u.id, body.on !== false));
    if (path === '/api/report' && m === 'POST') return out(engine.report(u.id, Number(body.slotIdx), body.reason));
    return json(res, 404, { ok: false, message: 'לא נמצא' });
  }

  async function admin(req, res, url) {
    if (!adminOk(req)) return json(res, 401, { ok: false, message: 'מפתח ניהול שגוי' });
    const path = url.pathname; const body = req.method === 'POST' ? JSON.parse((await readBody(req, 16 * 1024)).toString() || '{}') : {};
    if (path === '/api/admin/overview') {
      const s = engine.snapshot(null);
      const reports = db.prepare(`SELECT p.id, p.slot_idx slotIdx, p.reason, p.status, p.created_ms at, u.name speaker, r.title FROM reports p JOIN slots s ON s.idx=p.slot_idx
        LEFT JOIN users u ON u.id=s.speaker_id LEFT JOIN recordings r ON r.id=s.recording_id WHERE p.status='open' ORDER BY p.id DESC LIMIT 50`).all();
      const pending = db.prepare("SELECT r.id, r.title, r.status, r.reject_reason reason, u.name FROM recordings r JOIN users u ON u.id=r.user_id WHERE r.status IN ('pending','rejected') ORDER BY r.created_ms DESC LIMIT 20").all();
      const money = db.prepare("SELECT COALESCE(SUM(amount_cents),0) t, COUNT(*) n FROM charges WHERE status='captured'").get();
      const ugc = db.prepare("SELECT g.id, g.kind, g.ref, g.reason, g.target_id targetId, t.name target, p.name reporter, g.created_ms at FROM ugc_reports g LEFT JOIN users t ON t.id=g.target_id LEFT JOIN users p ON p.id=g.reporter_id WHERE g.status='open' ORDER BY g.id DESC LIMIT 50").all();
      return json(res, 200, { ok: true, now: s.now, next: s.next, question: s.question, reports, ugc, pending, revenue: money, payments: payments.kind, moderation: moderation.kind });
    }
    if (path === '/api/admin/stop') return json(res, 200, await engine.adminStop({ refund: !!body.refund, ban: !!body.ban }));
    if (path === '/api/admin/ugc-report') return json(res, 200, engine.resolveUgcReport(Number(body.id), body.status === 'actioned' ? 'actioned' : 'dismissed'));
    if (path === '/api/admin/ban-user') { db.prepare('UPDATE users SET banned=1 WHERE id=?').run(String(body.id)); engine.touch(); return json(res, 200, { ok: true }); }
    if (path === '/api/admin/report') return json(res, 200, engine.resolveReport(Number(body.id), body.status === 'actioned' ? 'actioned' : 'dismissed'));
    if (path === '/api/admin/question') return json(res, 200, await engine.setDailyQuestion(body.text, 'admin'));
    if (path === '/api/admin/remove-recording') { db.prepare("UPDATE recordings SET status='removed' WHERE id=?").run(String(body.id)); engine.touch(); return json(res, 200, { ok: true }); }
    return json(res, 404, { ok: false });
  }

  function media(req, res, url) {
    const mm = url.pathname.match(/^\/media\/rec\/(r_[a-f0-9]+|r_demo_[a-z]+)$/); const av = url.pathname.match(/^\/media\/avatar\/(u_[a-f0-9]+)$/);
    if (av) {
      const f = join(cfg.dataDir, 'audio', 'avatar_' + av[1]); if (!existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': db.prepare('SELECT value FROM meta WHERE key=?').get('avatar_mime_' + av[1])?.value || 'image/jpeg', 'cache-control': 'public, max-age=300' }); return createReadStream(f).pipe(res);
    }
    if (!mm) { res.writeHead(404); return res.end(); }
    const rec = engine.recording(mm[1]);
    // audio is public only once it has gone (or is going) on air: previews of pending recordings stay on the owner's device
    const aired = rec && db.prepare('SELECT 1 FROM slots WHERE recording_id=? AND start_ms<=?').get(rec.id, clock());
    if (!rec || !rec.file || !existsSync(rec.file) || !(aired || rec.reusable)) { res.writeHead(404); return res.end(); }
    const size = statSync(rec.file).size; const range = req.headers.range;
    const headers = { 'content-type': rec.mime || 'audio/mpeg', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=3600' };
    if (range) {
      const [a, b] = range.replace(/bytes=/, '').split('-'); const start = Number(a) || 0; const end = b ? Math.min(Number(b), size - 1) : size - 1;
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 }); return createReadStream(rec.file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'content-length': size }); createReadStream(rec.file).pipe(res);
  }

  const LEGAL = { '/privacy': 'privacy', '/terms': 'terms', '/support': 'support' };
  function legal(res, name) {
    const html = readFileSync(join(PUBLIC, 'legal', name + '.html'), 'utf8').replaceAll('{{SUPPORT_EMAIL}}', cfg.supportEmail);
    res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' }); res.end(html);
  }
  // Hosts and CDNs may keep .js/.css for days whatever we send, so the app's own files are addressed as /v<build>/…:
  // the page names the build, every module imported from it inherits the prefix, and a new build is a new address that no cache has seen.
  const BUILD = (() => { let m = 0; for (const f of ['index.html', 'app.js', 'speak.js', 'sheets.js', 'core.js', 'icons.js', 'player.js', 'fx.js', 'styles.css']) { try { m = Math.max(m, statSync(join(PUBLIC, f)).mtimeMs); } catch { /* missing in a test tree */ } } return Math.floor(m / 1000).toString(36); })();
  function indexHtml(res) {
    const html = readFileSync(join(PUBLIC, 'index.html'), 'utf8').replace('href="/styles.css"', `href="/v${BUILD}/styles.css"`).replace('src="/app.js"', `src="/v${BUILD}/app.js"`);
    res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' }); res.end(html);
  }
  function serveStatic(req, res, url) {
    if (LEGAL[url.pathname]) return legal(res, LEGAL[url.pathname]);
    let p = decodeURIComponent(url.pathname); let versioned = false;
    const v = /^\/v[0-9a-z]+(\/.*)$/.exec(p); if (v) { p = v[1]; versioned = true; }
    if (p === '/' ) return indexHtml(res); if (p === '/admin') p = '/admin.html';
    const f = normalize(join(PUBLIC, p)); if (!f.startsWith(PUBLIC) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('לא נמצא'); }
    const ext = extname(f); const immutable = versioned || /\/(fonts|assets)\//.test(p);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', ...(p === '/sw.js' ? { 'service-worker-allowed': '/' } : {}) });
    createReadStream(f).pipe(res);
  }

  // the iOS app loads its files from capacitor://localhost and talks to this server: allow exactly those origins
  const APP_ORIGINS = new Set(['capacitor://localhost', 'ionic://localhost', 'https://localhost', 'http://localhost', ...(cfg.corsOrigins || [])]);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const origin = req.headers.origin;
      if (origin && APP_ORIGINS.has(origin)) {
        res.setHeader('access-control-allow-origin', origin); res.setHeader('vary', 'Origin');
        res.setHeader('access-control-allow-headers', 'x-token, content-type, range'); res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('access-control-expose-headers', 'content-range, accept-ranges, content-length');
        if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-max-age': '600' }); return res.end(); }
      }
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (url.pathname.startsWith('/media/')) return media(req, res, url);
      return serveStatic(req, res, url);
    } catch (e) {
      if (!res.headersSent) json(res, e.status || (e instanceof SyntaxError ? 400 : 500), { ok: false, message: e.status === 413 ? 'הקובץ גדול מדי' : 'שגיאה' });
      if (!e.status && !(e instanceof SyntaxError)) console.error('[server]', e);
    }
  });
  await new Promise((r) => server.listen(cfg.port, r));
  const port = server.address().port;
  const close = async () => { clearInterval(tickTimer); clearInterval(hb); stopDemo(); for (const c of conns) c.res.end(); conns.clear(); await new Promise((r) => server.close(r)); server.closeAllConnections?.(); db.close(); };
  return { server, engine, cfg, db, payments, port, close, url: `http://127.0.0.1:${port}` };
}
