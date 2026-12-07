import { openDb } from '../server/db.js';
import { Engine } from '../server/engine.js';
import { MockPayments } from '../server/payments.js';
import { MockModeration } from '../server/moderation.js';
import { loadConfig } from '../server/config.js';

export const S = 60000;
export function make({ freeEvery = 5, slotMs = S, payDelay = 0, graceMs = 3000, moderation, notifier = null } = {}) {
  const clock = { t: Math.floor(1_800_000_000_000 / slotMs) * slotMs + 1000 };
  const now = () => clock.t;
  const cfg = loadConfig({ slotMs, freeEvery, mockAuthDelayMs: payDelay, settleGraceMs: graceMs, dataDir: '/tmp/wm-test', port: 0 });
  const db = openDb(':memory:');
  const payments = new MockPayments(db, { delayMs: payDelay, clock: now });
  const engine = new Engine({ db, cfg, payments, moderation: moderation || new MockModeration({ delayMs: 0 }), notifier, clock: now });
  const env = {
    engine, db, payments, clock, cfg,
    async advanceTo(t) { clock.t = t; await engine.tick(); },
    async advance(ms) { await env.advanceTo(clock.t + ms); },
    slotStart: (i) => engine.slotStart(i),
    // lets the (async) moderation settle: returns as soon as nothing is pending, or after 100 ms for tests that hold a recording pending on purpose
    async flush() { for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 2)); if (!db.prepare("SELECT 1 FROM recordings WHERE status='pending'").get()) return; } },
    async speaker(name, { card = 'ok', title = `${name} מדבר/ת על משהו מעניין`, city = 'ירושלים', approved = true } = {}) {
      const { id } = engine.createUser(); engine.setProfile(id, { name: name.padEnd(2, '.'), city }); if (card) engine.setMockCard(id, card);
      const r = engine.createRecording(id, { title, durationMs: 30000, mime: 'audio/webm', file: '/nonexistent', sizeBytes: 50000, hintTranscript: '' });
      if (approved) await env.flush();
      return { id, rec: r.id, name };
    },
  };
  return env;
}
