// Payment adapters. The engine only talks to this interface:
//   authorize({userId, amountCents, idem, card}) -> {ok, ref} | {ok:false, code, message}
//   capture({ref, amountCents, idem})            -> {ok, ref} | {ok:false, code, message}
//   release({ref})  cancel an authorisation (no charge)
//   refund({ref})   give money back after a capture
// Pattern: authorise at bid time (manual capture), capture ONLY the winner at the bell,
// release everyone else. The capture is keyed by the slot, so it can happen once.
import { randomBytes } from 'node:crypto';

export const TEST_CARDS = {
  ok:           { last4: '4242', label: 'Test card (valid)',            behavior: 'ok' },
  declined:     { last4: '0002', label: 'Test card (declined at bid)',     behavior: 'decline_auth' },
  capture_fail: { last4: '0341', label: 'Test card (fails at charge)',      behavior: 'fail_capture' },
};

export class MockPayments {
  constructor(db, { delayMs = 0, clock = Date.now } = {}) { this.db = db; this.delayMs = delayMs; this.clock = clock; this.kind = 'mock'; }
  async _wait() { if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs)); }
  async authorize({ userId, amountCents, idem, card }) {
    await this._wait();
    const existing = this.db.prepare('SELECT * FROM mock_payments WHERE idem=?').get(idem);
    if (existing) return { ok: true, ref: existing.ref };
    if (!card) return { ok: false, code: 'no_card', message: 'No payment method saved' };
    if (card.behavior === 'decline_auth') return { ok: false, code: 'card_declined', message: 'Card declined' };
    const ref = 'mockpi_' + randomBytes(6).toString('hex');
    this.db.prepare('INSERT INTO mock_payments(ref,user_id,amount_cents,state,idem,created_ms) VALUES(?,?,?,?,?,?)')
      .run(ref, userId, amountCents, 'authorized', idem, this.clock());
    return { ok: true, ref };
  }
  async capture({ ref, amountCents, card }) {
    await this._wait();
    const p = this.db.prepare('SELECT * FROM mock_payments WHERE ref=?').get(ref);
    if (!p) return { ok: false, code: 'unknown', message: 'Payment not found' };
    if (p.state === 'captured') return { ok: true, ref };           // idempotent
    if (p.state !== 'authorized') return { ok: false, code: 'bad_state', message: 'This payment is no longer active' };
    if (card?.behavior === 'fail_capture') {
      this.db.prepare("UPDATE mock_payments SET state='failed' WHERE ref=?").run(ref);
      return { ok: false, code: 'capture_failed', message: 'Charge failed' };
    }
    this.db.prepare("UPDATE mock_payments SET state='captured', amount_cents=? WHERE ref=?").run(amountCents, ref);
    return { ok: true, ref };
  }
  async release({ ref }) {
    if (!ref) return { ok: true };
    this.db.prepare("UPDATE mock_payments SET state='released' WHERE ref=? AND state='authorized'").run(ref);
    return { ok: true };
  }
  async refund({ ref }) {
    this.db.prepare("UPDATE mock_payments SET state='refunded' WHERE ref=? AND state='captured'").run(ref);
    return { ok: true };
  }
  // test/inspection helper: money actually taken, per user
  capturedByUser() {
    const rows = this.db.prepare("SELECT user_id, SUM(amount_cents) c, COUNT(*) n FROM mock_payments WHERE state='captured' GROUP BY user_id").all();
    return Object.fromEntries(rows.map((r) => [r.user_id, { cents: r.c, count: r.n }]));
  }
}

// ---- Stripe (test or live keys). Not exercised in this repo's tests against the real API. ----
export class StripePayments {
  constructor({ secretKey, fetchImpl = fetch }) { this.key = secretKey; this.fetch = fetchImpl; this.kind = 'stripe'; }
  async _post(path, params, idem) {
    const body = new URLSearchParams();
    const add = (k, v) => { if (v === undefined || v === null) return; if (typeof v === 'object') for (const [a, b] of Object.entries(v)) add(`${k}[${a}]`, b); else body.append(k, String(v)); };
    for (const [k, v] of Object.entries(params || {})) add(k, v);
    const res = await this.fetch('https://api.stripe.com/v1' + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/x-www-form-urlencoded', ...(idem ? { 'Idempotency-Key': idem } : {}) },
      body,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }
  async _get(path) {
    const res = await this.fetch('https://api.stripe.com/v1' + path, { headers: { Authorization: 'Bearer ' + this.key } });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  }
  async createCustomerAndSetup(userId) {
    const c = await this._post('/customers', { metadata: { userId } });
    const s = await this._post('/setup_intents', { customer: c.json.id, usage: 'off_session', 'payment_method_types[]': 'card' });
    return { customer: c.json.id, clientSecret: s.json.client_secret, setupIntentId: s.json.id };
  }
  async paymentMethodFromSetup(setupIntentId) {
    const r = await this._get('/setup_intents/' + encodeURIComponent(setupIntentId));
    const pm = r.json.payment_method;
    if (!pm || r.json.status !== 'succeeded') return null;
    const p = await this._get('/payment_methods/' + pm);
    return { customer: r.json.customer, pm, last4: p.json.card?.last4 || '----' };
  }
  async authorize({ amountCents, idem, card }) {
    if (!card?.pm) return { ok: false, code: 'no_card', message: 'No payment method saved' };
    const r = await this._post('/payment_intents', {
      amount: amountCents, currency: 'usd', customer: card.customer, payment_method: card.pm,
      capture_method: 'manual', confirm: 'true', off_session: 'true',
      description: 'The World\'s Mic — bid',
    }, idem);
    if (r.status >= 400 || r.json.status !== 'requires_capture') return { ok: false, code: r.json.error?.code || 'card_declined', message: r.json.error?.message || 'Card declined' };
    return { ok: true, ref: r.json.id };
  }
  async capture({ ref, amountCents }) {
    const r = await this._post(`/payment_intents/${ref}/capture`, { amount_to_capture: amountCents }, 'cap_' + ref);
    if (r.status >= 400 && r.json.error?.code !== 'payment_intent_unexpected_state') return { ok: false, code: r.json.error?.code || 'capture_failed', message: r.json.error?.message || 'Charge failed' };
    return { ok: true, ref };
  }
  async release({ ref }) { if (ref) await this._post(`/payment_intents/${ref}/cancel`, {}, 'cancel_' + ref); return { ok: true }; }
  async refund({ ref }) { await this._post('/refunds', { payment_intent: ref }, 'refund_' + ref); return { ok: true }; }
}

export function makePayments(cfg, db, opts = {}) {
  if (cfg.payments === 'stripe') return new StripePayments({ secretKey: cfg.stripeSecretKey, fetchImpl: opts.fetchImpl });
  return new MockPayments(db, { delayMs: cfg.mockAuthDelayMs, clock: opts.clock });
}
