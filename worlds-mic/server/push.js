// Web Push (VAPID). Keys are generated once and kept in the DB, so push works with no third-party account.
// Only "someone you follow is on air" style events are pushed; everything else stays in the in-app list.
import webpush from 'web-push';
import { meta } from './db.js';

const PUSH_KINDS = new Set(['on_air', 'you_on_air']);

export class PushNotifier {
  constructor(db, cfg, { sender } = {}) {
    this.db = db;
    let pub = meta(db, 'vapid_public'), priv = meta(db, 'vapid_private');
    if (!pub || !priv) { const k = webpush.generateVAPIDKeys(); pub = k.publicKey; priv = k.privateKey; meta(db, 'vapid_public', pub); meta(db, 'vapid_private', priv); }
    this.publicKey = pub;
    webpush.setVapidDetails(cfg.vapidSubject, pub, priv);
    this.sender = sender || ((sub, payload) => webpush.sendNotification(sub, payload, { TTL: 90, urgency: 'high' }));
    this.sent = 0;
  }
  subscribe(userId, sub) {
    if (!sub?.endpoint) return false;
    this.db.prepare('INSERT INTO push_subs(endpoint,user_id,json) VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, json=excluded.json').run(sub.endpoint, userId, JSON.stringify(sub));
    return true;
  }
  send(userIds, n) {
    if (!PUSH_KINDS.has(n.kind)) return;
    const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url || '/', slotIdx: n.slotIdx });
    for (const id of userIds) {
      for (const row of this.db.prepare('SELECT * FROM push_subs WHERE user_id=?').all(id)) {
        Promise.resolve(this.sender(JSON.parse(row.json), payload)).then(() => { this.sent++; }).catch((e) => {
          if (e?.statusCode === 404 || e?.statusCode === 410) this.db.prepare('DELETE FROM push_subs WHERE endpoint=?').run(row.endpoint);
        });
      }
    }
  }
}
