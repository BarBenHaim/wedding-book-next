// All tunables in one place. Everything can be overridden by env vars.
const env = process.env;
const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));

export function loadConfig(overrides = {}) {
  const demo = env.DEMO === '1' || env.DEMO === 'true';
  const cfg = {
    port: int(env.PORT, 3000),
    dataDir: env.DATA_DIR || new URL('../data', import.meta.url).pathname,
    demo,
    // --- schedule ---
    slotMs: int(env.SLOT_SECONDS, 60) * 1000,        // one speaker slot
    freeEvery: int(env.FREE_EVERY, 1),               // every Nth slot is free; 1 = every minute is a free, queue-only turn (no money); 0 = never
    // --- auction ---
    startPriceCents: int(env.START_PRICE_CENTS, 100),    // auction opens at $1
    minIncrementCents: int(env.MIN_INCREMENT_CENTS, 100),// whole-dollar raises
    maxBidCents: int(env.MAX_BID_CENTS, 50000),          // $500 safety cap
    settleGraceMs: int(env.SETTLE_GRACE_MS, 3000),       // wait for in-flight authorisations at the bell
    maxRecordingMs: int(env.MAX_RECORDING_SECONDS, 60) * 1000,
    maxUploadBytes: int(env.MAX_UPLOAD_BYTES, 6 * 1024 * 1024),
    // --- integrations (mock unless keys are present) ---
    payments: env.STRIPE_SECRET_KEY ? 'stripe' : 'mock',
    stripeSecretKey: env.STRIPE_SECRET_KEY || '',
    stripePublishableKey: env.STRIPE_PUBLISHABLE_KEY || '',
    mockAuthDelayMs: int(env.MOCK_PAY_DELAY_MS, 120),
    moderation: env.ANTHROPIC_API_KEY && (env.ELEVENLABS_API_KEY || env.OPENAI_API_KEY) ? 'ai' : 'mock',
    anthropicKey: env.ANTHROPIC_API_KEY || '',
    anthropicModel: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    elevenlabsKey: env.ELEVENLABS_API_KEY || '',
    openaiKey: env.OPENAI_API_KEY || '',
    mockModerationMs: int(env.MOCK_MODERATION_MS, 1800),
    adminKey: env.ADMIN_KEY || (demo ? 'demo-admin' : ''),
    vapidSubject: env.VAPID_SUBJECT || 'mailto:admin@example.com',
    publicUrl: env.PUBLIC_URL || '',
    googleClientId: env.GOOGLE_CLIENT_ID || '',          // OAuth web client id (public); without it the Google button is simply not shown
    appleClientId: env.APPLE_CLIENT_ID || 'app.kol.voice',  // the iOS bundle id: the audience of Sign in with Apple identity tokens
    supportEmail: env.SUPPORT_EMAIL || 'support@example.com',   // shown on /privacy /terms /support
    corsOrigins: String(env.CORS_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean),   // extra browser origins allowed to call the API (dev only)
    tickMs: int(env.TICK_MS, 200),
    tz: env.APP_TZ || 'Asia/Jerusalem',                  // the "day" of the daily question
    ...overrides,
  };
  return cfg;
}

export const TOPICS = [
  'טכנולוגיה', 'כסף', 'יחסים', 'קריירה', 'אמנות', 'בריאות',
  'פילוסופיה', 'הומור', 'מדע', 'משפחה', 'נסיעות', 'קהילה',
];

export const REACTIONS = ['interested', 'agree', 'disagree', 'more'];
