import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL,
  name TEXT, city TEXT, bio TEXT DEFAULT '', avatar_emoji TEXT, avatar_hue INTEGER DEFAULT 0, has_photo INTEGER DEFAULT 0,
  card_json TEXT, stripe_customer TEXT,
  is_demo INTEGER DEFAULT 0, banned INTEGER DEFAULT 0, created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL, email TEXT, secret TEXT, created_ms INTEGER NOT NULL, PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS idx_identities_user ON identities(user_id);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'personal', question_id TEXT,
  file TEXT, mime TEXT, duration_ms INTEGER NOT NULL, size_bytes INTEGER DEFAULT 0, hint_transcript TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',   -- pending|approved|rejected|aired|removed
  stage TEXT DEFAULT '',                     -- transcribing|checking|matching
  transcript TEXT, language TEXT, topics_json TEXT DEFAULT '[]', reject_reason TEXT, moderation_json TEXT,
  reusable INTEGER DEFAULT 0, speech_text TEXT, created_ms INTEGER NOT NULL, aired_ms INTEGER
);
CREATE TABLE IF NOT EXISTS slots (
  idx INTEGER PRIMARY KEY, kind TEXT NOT NULL, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL,
  outcome TEXT,                 -- sold|free|fallback_free|empty|skipped|stopped
  speaker_id TEXT, recording_id TEXT, price_cents INTEGER DEFAULT 0, settled_ms INTEGER, stopped_ms INTEGER
);
CREATE TABLE IF NOT EXISTS bids (
  id INTEGER PRIMARY KEY AUTOINCREMENT, slot_idx INTEGER NOT NULL, user_id TEXT NOT NULL, recording_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL, status TEXT NOT NULL,  -- pending|active|outbid|won|lost|rejected|failed|released
  auth_ref TEXT, reason TEXT, received_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS bids_slot ON bids(slot_idx, status);
CREATE TABLE IF NOT EXISTS charges (
  slot_idx INTEGER PRIMARY KEY, bid_id INTEGER, user_id TEXT NOT NULL, amount_cents INTEGER NOT NULL,
  ref TEXT, status TEXT NOT NULL, created_ms INTEGER NOT NULL, is_demo_seed INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS free_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, recording_id TEXT NOT NULL,
  joined_ms INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'waiting'   -- waiting|used|left
);
CREATE TABLE IF NOT EXISTS reactions (
  slot_idx INTEGER, user_id TEXT, type TEXT, created_ms INTEGER, PRIMARY KEY (slot_idx, user_id, type)
);
CREATE TABLE IF NOT EXISTS ratings (slot_idx INTEGER, user_id TEXT, stars INTEGER, created_ms INTEGER, PRIMARY KEY (slot_idx, user_id));
CREATE TABLE IF NOT EXISTS listens (slot_idx INTEGER, user_id TEXT, first_ms INTEGER, last_ms INTEGER, PRIMARY KEY (slot_idx, user_id));
CREATE TABLE IF NOT EXISTS follows (follower_id TEXT, speaker_id TEXT, created_ms INTEGER, slot_idx INTEGER, PRIMARY KEY (follower_id, speaker_id));
CREATE TABLE IF NOT EXISTS topic_subs (user_id TEXT, topic TEXT, PRIMARY KEY (user_id, topic));
CREATE TABLE IF NOT EXISTS question_subs (user_id TEXT, question_id TEXT, notified INTEGER DEFAULT 0, PRIMARY KEY (user_id, question_id));
CREATE TABLE IF NOT EXISTS question_comments (id INTEGER PRIMARY KEY AUTOINCREMENT, question_id TEXT NOT NULL, user_id TEXT NOT NULL, text TEXT NOT NULL, created_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_qc ON question_comments(question_id, id);
CREATE TABLE IF NOT EXISTS daily_questions (id TEXT PRIMARY KEY, day TEXT UNIQUE, text TEXT NOT NULL, source TEXT, created_ms INTEGER);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, slot_idx INTEGER, user_id TEXT, reason TEXT, created_ms INTEGER, status TEXT DEFAULT 'open'
);
CREATE TABLE IF NOT EXISTS blocks (user_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_ms INTEGER NOT NULL, PRIMARY KEY (user_id, blocked_id));
CREATE TABLE IF NOT EXISTS ugc_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id TEXT NOT NULL, target_id TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT, reason TEXT, created_ms INTEGER NOT NULL, status TEXT DEFAULT 'open'
);
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, user_id TEXT, json TEXT);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, kind TEXT, title TEXT, body TEXT, slot_idx INTEGER, created_ms INTEGER, read INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mock_payments (
  ref TEXT PRIMARY KEY, user_id TEXT, amount_cents INTEGER, state TEXT, idem TEXT UNIQUE, created_ms INTEGER
);
`;

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  try { db.exec('ALTER TABLE recordings ADD COLUMN manual_join INTEGER DEFAULT 0'); } catch { /* already there */ }   // 1 = the speaker joins the line with a button instead of automatically
  return db;
}

// tiny helpers so call sites stay readable
export const q = {
  get: (db, sql, ...p) => db.prepare(sql).get(...p),
  all: (db, sql, ...p) => db.prepare(sql).all(...p),
  run: (db, sql, ...p) => db.prepare(sql).run(...p),
};
export function meta(db, key, value) {
  if (value === undefined) return db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value;
  db.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}
