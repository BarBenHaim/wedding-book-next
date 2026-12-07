// Demo mode: six synthetic speakers whose recordings are real audio files (robotic radio voices, generated
// locally by scripts/make-demo-audio.sh). A "demo bidder" keeps the auction alive. Everything it does goes
// through the same engine API as a real user, with the mock payment provider.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { detectLanguage, pickTopics } from './moderation.js';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'demo-audio');

export const DEMO_SPEAKERS = [
  { key: 'maya',  name: 'Maya', city: 'Tokyo', emoji: 'a03', hue: 340, bio: 'Left the office. Still laughing about it.', title: 'Tomorrow I quit the job my mother dreamed of', lang: 'en', voice: 'en-us+f3', rate: '150', pitch: '48',
    text: 'Tomorrow I quit the job my mother dreamed of for me. Eight years in an office with a view of the parking lot. I have been in Tokyo for two months, sitting in a tiny cafe, and suddenly I heard myself laughing. So here it is, out loud, to the whole world: tomorrow, I start my life.' },
  { key: 'erez',  name: 'Marcus', city: 'Chicago', emoji: 'a04', hue: 210, bio: 'Speaks rarely. Usually about money and time.', title: 'Money doesn’t buy happiness. It buys one hour a week', lang: 'en', daily: true, voice: 'en-us+m3', rate: '146', pitch: '26',
    text: 'Does money really buy happiness? Here is what I learned. When I earned the least, I was the calmest. What buys happiness is not the money, it is the time. I buy one hour a week in which nobody needs me, and in that hour, I feel rich.' },
  { key: 'elise', name: 'Elise', city: 'Lisbon', emoji: 'a01', hue: 28, bio: 'Cooks with her grandmother’s voicemails.', title: 'I cooked soup using only my grandmother’s voicemails', lang: 'en', voice: 'en-us', rate: '158', pitch: '30',
    text: 'Last winter I kept every voicemail my grandmother ever left me. Forty one of them. Today I cooked her soup using only her voice. She says: a little more salt, no, less. And I realized the recipe was never the point. The point was hearing someone care whether I ate. So call your grandmother. Right now.' },
  { key: 'roger', name: 'Roger', city: 'Austin', emoji: 'a06', hue: 120, bio: 'Night bus driver. Professional nodder.', title: 'What a night bus taught me about listening', lang: 'en', voice: 'en-us', rate: '158', pitch: '30',
    text: 'I drive a night bus. Six hours, same loop, and you learn that people say the truest things at three in the morning, mostly to the window. Nobody wants advice. They want someone to nod. So tonight, if someone starts talking, just nod. That is the entire secret.' },
  { key: 'dalit', name: 'Dalia', city: 'Tel Aviv', emoji: 'a08', hue: 52, bio: 'Balcony gardener.', title: 'One lemon, three years of patience', lang: 'en', voice: 'en-gb+f2', rate: '152', pitch: '42',
    text: 'Hello, this is Dalia from Tel Aviv, and I want to tell you about the lemon that grew on my balcony. I bought a sapling at the market, and for three years it gave nothing. I almost pulled it out. And then, one morning, there it was: one lemon, crooked, green, proud. I waited three years for it, and it was worth every minute.' },
  { key: 'noa',   name: 'Noa', city: 'Berlin', emoji: 'a11', hue: 270, bio: 'Composer. Records the city.', title: 'The new sound of the Berlin subway', lang: 'en', voice: 'en-gb+f4', rate: '148', pitch: '55',
    text: 'Every morning at four minutes past seven one train arrives at my station, and it chimes a B flat. I have been recording it for a year. Today I understood that the whole city is singing. We only have to stop talking and listen.' },
];

export function demoFile(key) { const f = join(DIR, key + '.mp3'); return existsSync(f) ? f : null; }

export function seedDemo(engine) {
  const { db } = engine;
  if (db.prepare("SELECT 1 FROM users WHERE is_demo=1").get()) return;
  const card = JSON.stringify({ type: 'mock', last4: '4242', label: 'demo', behavior: 'ok', preset: 'ok' });
  const dq = engine.dailyQuestion();
  let durations = {}; try { durations = JSON.parse(readFileSync(join(DIR, 'durations.json'), 'utf8')); } catch { /* defaults */ }
  for (const s of DEMO_SPEAKERS) {
    const { id } = engine.createUser({ demo: true, name: s.name, city: s.city, bio: s.bio, emoji: s.emoji, hue: s.hue });
    db.prepare('UPDATE users SET card_json=? WHERE id=?').run(card, id);
    const file = demoFile(s.key);
    const dur = durations[s.key] || 20000;
    const recId = 'r_' + s.key.padEnd(2, '0').split('').map((c) => c.charCodeAt(0).toString(16)).join('').slice(0, 12);
    engine.createRecording(id, { id: recId, title: s.title, kind: s.daily ? 'daily' : 'personal', questionId: s.daily ? dq.id : null, durationMs: dur, mime: 'audio/mpeg', file, sizeBytes: 90000, speechText: s.text, reusable: 1, status: 'approved' });
    db.prepare('UPDATE recordings SET transcript=?, language=?, topics_json=? WHERE id=?').run(s.text, detectLanguage(s.text), JSON.stringify(pickTopics(s.title + ' ' + s.text)), recId);
  }
}

// keeps the auction alive: every minute a demo bidder or two raise the price at random moments
export function startDemoDriver(engine) {
  const demoUsers = () => engine.db.prepare('SELECT * FROM users WHERE is_demo=1').all();
  const approved = (uid) => engine.db.prepare("SELECT id FROM recordings WHERE user_id=? AND status='approved' AND reusable=1").get(uid)?.id;
  let timers = [];
  let lastAuction = null;
  const refill = () => {
    for (const u of demoUsers().sort(() => Math.random() - 0.5)) {
      const q = engine._queueRows();
      if (q.length >= 2) break;
      const r = approved(u.id); if (r && !q.some((x) => x.user_id === u.id)) engine.joinFreeQueue(u.id, r);
    }
  };
  const loop = () => {
    const n = engine.auctionSlotIdx();
    refill();
    if (n === null || n === lastAuction) return; lastAuction = n;
    timers.forEach(clearTimeout); timers = [];
    const slotMs = engine.S; const bidders = demoUsers().filter((u) => approved(u.id)).sort(() => Math.random() - 0.5).slice(0, 3);
    if (Math.random() < 0.12) return;                        // sometimes nobody bids: the free speaker takes the minute
    bidders.forEach((u, i) => {
      const at = slotMs * (0.25 + 0.2 * i + Math.random() * 0.12);
      timers.push(setTimeout(async () => {
        if (engine.auctionSlotIdx() !== n) return;
        const min = engine.minNextBid(n); const raise = Math.random() < 0.3 ? 100 : 0;
        const r = await engine.placeBid(u.id, { recordingId: approved(u.id), amountCents: min + raise });
        if (!r.ok && r.code === 'already_leading') return;
      }, at));
    });
  };
  const iv = setInterval(loop, 1000); loop();
  return () => { clearInterval(iv); timers.forEach(clearTimeout); };
}
