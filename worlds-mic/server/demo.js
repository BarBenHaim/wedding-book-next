// Demo mode: six synthetic speakers whose recordings are real audio files (robotic radio voices, generated
// locally by scripts/make-demo-audio.sh). A "demo bidder" keeps the auction alive. Everything it does goes
// through the same engine API as a real user, with the mock payment provider.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { detectLanguage, pickTopics } from './moderation.js';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'demo-audio');

export const DEMO_SPEAKERS = [
  { key: 'maya',  name: 'מאיה', city: 'טוקיו', emoji: 'a03', hue: 340, bio: 'עזבתי את המשרד. עוד לא הבנתי למה אני צוחקת.', title: '״מחר אני מתפטרת מהעבודה שאמא שלי חלמה שתהיה לי״', lang: 'he',
    text: 'מחר אני מתפטרת מהעבודה שאמא שלי חלמה שתהיה לי. שמונה שנים ישבתי במשרד עם נוף לחניון. אני בטוקיו כבר חודשיים, יושבת בקפה קטן, ופתאום שמעתי את עצמי צוחקת. אז הנה, בקול, לכל העולם: מחר אני מתחילה את החיים שלי.' },
  { key: 'erez',  name: 'ארז', city: 'חיפה', emoji: 'a04', hue: 210, bio: 'מדבר מעט, ובדרך כלל על כסף וזמן.', title: 'כסף לא קונה אושר. הוא קונה שעה בשבוע', lang: 'he', daily: true,
    text: 'האם כסף באמת קונה אושר? אני אגיד לכם מה למדתי. כשהרווחתי הכי מעט, הייתי הכי רגוע. מה שקונה אושר זה לא הכסף, זה הזמן. אני קונה שעה בשבוע שבה אף אחד לא צריך אותי, ושם אני מרגיש עשיר.' },
  { key: 'elise', name: 'Elise', city: 'Lisbon', emoji: 'a01', hue: 28, bio: 'Cooks with her grandmother’s voicemails.', title: 'I cooked soup using only my grandmother’s voicemails', lang: 'en',
    text: 'Last winter I kept every voicemail my grandmother ever left me. Forty one of them. Today I cooked her soup using only her voice. She says: a little more salt, no, less. And I realized the recipe was never the point. The point was hearing someone care whether I ate. So call your grandmother. Right now.' },
  { key: 'roger', name: 'Roger', city: 'Austin', emoji: 'a06', hue: 120, bio: 'Night bus driver. Professional nodder.', title: 'What a night bus taught me about listening', lang: 'en',
    text: 'I drive a night bus. Six hours, same loop, and you learn that people say the truest things at three in the morning, mostly to the window. Nobody wants advice. They want someone to nod. So tonight, if someone starts talking, just nod. That is the entire secret.' },
  { key: 'dalit', name: 'דלית', city: 'תל אביב', emoji: 'a08', hue: 52, bio: 'גננית של מרפסת.', title: 'לימון אחד, שלוש שנים של סבלנות', lang: 'he',
    text: 'שלום, אני דלית מתל אביב, ואני רוצה לספר לכם על הלימון שגדל לי על המרפסת. קניתי שתיל בשוק, והוא לא נתן פרי שלוש שנים. כמעט עקרתי אותו. ואז, בבוקר אחד, ראיתי שם לימון אחד, עקום, ירוק, גאה. חיכיתי לו שלוש שנים והוא היה שווה כל רגע.' },
  { key: 'noa',   name: 'נועה', city: 'ברלין', emoji: 'a11', hue: 270, bio: 'מלחינה. מקליטה את העיר.', title: 'ההצבעה החדשה של הרכבת התחתית בברלין', lang: 'he',
    text: 'כל בוקר בשבע וארבע דקות מגיעה רכבת אחת לתחנה שלי, והיא מצלצלת בצליל מי במול. אני מקליטה אותו כבר שנה. היום הבנתי שהעיר שלמה שרה, רק צריך להפסיק לדבר ולהקשיב.' },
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
