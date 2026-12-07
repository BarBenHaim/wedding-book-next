// End to end over real HTTP + SSE with two separate clients (a virtual clock makes minutes instant; everything else is the real server).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';

const MP3 = readFileSync(new URL('../demo-audio/maya.mp3', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000, what = 'condition') { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout: ' + what); await sleep(25); } }

class Client {
  constructor(app, name) { this.app = app; this.name = name; this.states = []; this.events = []; }
  async init(profileName, city) {
    const s = await (await fetch(this.app.url + '/api/session', { method: 'POST' })).json(); this.token = s.token; this.id = s.id;
    assert.equal((await this.call('PUT', '/api/me', { name: profileName, city })).ok, true);
    assert.equal((await this.call('POST', '/api/card', { preset: 'ok' })).ok, true);
    this.ctl = new AbortController(); this.stream(); return this;
  }
  async call(method, path, body, headers = {}) { const r = await fetch(this.app.url + path, { method, headers: { 'x-token': this.token, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; }
  async stream() {
    const r = await fetch(this.app.url + '/api/stream?token=' + this.token, { signal: this.ctl.signal }); const dec = new TextDecoder(); let buf = '';
    (async () => { try { for await (const chunk of r.body) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /event: (.+)/.exec(blk)?.[1]; const data = /data: (.+)/.exec(blk)?.[1]; if (ev && data) { const d = JSON.parse(data); if (ev === 'state') this.states.push(d); else this.events.push({ ev, d }); } } } } catch { /* aborted */ } })();
  }
  get last() { return this.states.at(-1); }
  async record(title, { hint = '', durationMs = 19905 } = {}) {
    const q = new URLSearchParams({ title, kind: 'personal', durationMs, hint });
    const r = await fetch(this.app.url + '/api/recordings?' + q, { method: 'POST', headers: { 'x-token': this.token, 'content-type': 'audio/mpeg' }, body: MP3 }); return { status: r.status, ...(await r.json()) };
  }
  async recStatus(id) { const s = await (await fetch(this.app.url + '/api/state?token=' + this.token)).json(); return s.me.recordings.find((r) => r.id === id); }
  stop() { this.ctl.abort(); }
}

test('two clients, real HTTP+SSE: A bids $3, B bids $4 and wins, only B is charged, both hear the same point in time, next auction restarts at $1', async () => {
  const clock = { t: 1_900_000_000_000 }; const now = () => clock.t;
  const app = await createApp({ slotMs: 60000, freeEvery: 5, port: 0, dataDir: mkdtempSync(join(tmpdir(), 'wm-e2e-')), demo: false, mockAuthDelayMs: 0, mockModerationMs: 0, settleGraceMs: 0 }, { clock: now, notifier: null });
  const cl = []; try {
    const A = await new Client(app, 'A').init('אלה', 'חיפה'), B = await new Client(app, 'B').init('בועז', 'פריז'); cl.push(A, B);
    await until(() => A.last && B.last, 3000, 'first snapshots');
    const eng = app.engine; const c0 = eng.idxAt(now());
    // nobody is on air yet: an empty mic that says so
    assert.equal(A.last.now.status === 'empty' || A.last.now.status === 'settling', true);

    // --- recordings go through the check before they can be scheduled ---
    const ra = await A.record('למה כולם צריכים להקשיב יותר', { hint: 'אני חושבת שהקשבה היא הדבר הכי נדיר, כולם מחכים לתור שלהם לדבר, ולמה כולם צריכים להקשיב יותר' }); assert.equal(ra.ok, true);
    const rb = await B.record('מה למדתי מלגור בפריז', { hint: 'למדתי הרבה מלגור בפריז, מה למדתי מלגור בעיר זרה ובשפה אחרת' }); assert.equal(rb.ok, true);
    await until(async () => (await A.recStatus(ra.id)).status === 'approved' && (await B.recStatus(rb.id)).status === 'approved', 3000, 'approval');

    // --- a rejected recording: reason shown, cannot be scheduled ---
    const rr = await A.record('[reject] משהו לא ראוי'); await until(async () => (await A.recStatus(rr.id)).status === 'rejected', 3000, 'rejection');
    const rejected = await A.recStatus(rr.id); assert.ok(rejected.reason.length > 5);
    const bad = await A.call('POST', '/api/bid', { recordingId: rr.id, amountCents: 100 }); assert.equal(bad.ok, false); assert.equal((await A.call('POST', '/api/queue', { recordingId: rr.id })).ok, false);

    // --- the auction for the next minute: A $3, then B $4 ---
    const nextIdx = c0 + 1; assert.equal(eng.slotKind(nextIdx), 'paid');
    { const r = await A.call('POST', '/api/bid', { recordingId: ra.id, amountCents: 300 }); assert.equal(r.ok, true, JSON.stringify(r)); }
    await until(() => B.last?.next.auction?.topCents === 300, 3000, 'B sees $3');
    assert.equal((await B.call('POST', '/api/bid', { recordingId: rb.id, amountCents: 300 })).ok, false);   // equal is not a raise
    assert.equal((await B.call('POST', '/api/bid', { recordingId: rb.id, amountCents: 400 })).ok, true);
    await until(() => A.events.some((e) => e.ev === 'bid' && e.d.status === 'outbid'), 3000, 'A told they were outbid');
    await until(() => A.last.next.auction.leading === false && B.last.next.auction.leading, 3000, 'A not leading, B leading');

    // --- the bell: join B at second 23 and A at the same minute ---
    clock.t = eng.slotStart(nextIdx) + 23000; await eng.tick();
    await until(() => A.last.now.idx === nextIdx && B.last.now.idx === nextIdx && A.last.now.status === 'live', 3000, 'both on the new minute');
    for (const c of [A, B]) { const n = c.last.now; assert.equal(n.speaker.name, 'בועז'); assert.equal(n.outcome, 'sold'); assert.equal(n.priceCents, 400); assert.equal(n.recording.title, 'מה למדתי מלגור בפריז'); }
    assert.equal(A.last.now.startsAt, B.last.now.startsAt); assert.equal(A.last.now.recording.id, B.last.now.recording.id);
    assert.equal(A.last.serverNow - A.last.now.startsAt >= 23000, true);          // a listener joining now gets offset 23s, computed from the same server clock for everyone
    // --- charges: only B, once, $4 ---
    const cap = app.payments.capturedByUser(); assert.deepEqual(Object.fromEntries(Object.entries(cap).map(([k, v]) => [k, v.cents])), { [B.id]: 400 });
    assert.equal(app.db.prepare("SELECT COUNT(*) n FROM mock_payments WHERE state='authorized'").get().n, 0);
    await eng.tick(); await eng.tick(); assert.equal(app.db.prepare("SELECT COUNT(*) n FROM charges WHERE status='captured'").get().n, 1);
    // --- the next auction opens at $1, old bids do not carry over; A's recording is still usable ---
    const nxt = B.last.next; assert.equal(nxt.idx, nextIdx + 1); assert.equal(nxt.auction.topCents, null); assert.equal(nxt.auction.startPriceCents, 100); assert.equal(nxt.auction.minNextCents, 100); assert.equal(nxt.auction.bids, 0);
    assert.equal(A.last.me.recordings.find((r) => r.id === ra.id).status, 'approved');
    assert.equal(B.last.record.cents, 400); assert.equal(B.last.record.name, 'בועז');
    // --- the audio of a broadcast that is on air plays with Range; one that is only pending does not leak ---
    const full = await fetch(app.url + '/media/rec/' + rb.id); assert.equal(full.status, 200);
    const part = await fetch(app.url + '/media/rec/' + rb.id, { headers: { range: 'bytes=100-199' } }); assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 100);
    assert.equal((await fetch(app.url + '/media/rec/' + rr.id)).status, 404);
    assert.equal((await fetch(app.url + '/media/rec/' + ra.id)).status, 404);        // A's recording never aired
    // --- reactions land on the broadcast they were made on, even after the speaker changed ---
    const slotB = nextIdx; assert.equal((await A.call('POST', '/api/react', { slotIdx: slotB, type: 'agree' })).ok, true);
    // --- a late reaction (the speaker already changed 5s ago) is still saved to the right broadcast ---
    clock.t = eng.slotStart(nextIdx + 1) + 5000; await eng.tick(); await until(() => A.last.now.idx === nextIdx + 1, 3000, 'moved on');
    assert.equal((await B.call('POST', '/api/react', { slotIdx: slotB, type: 'interested' })).ok, true);
    assert.equal(app.db.prepare("SELECT COUNT(*) n FROM reactions WHERE slot_idx=? AND type='interested'").get(slotB).n, 1);
    // --- free minute: the 5th slot belongs to the queue; the auction for the paid minute after it opens when the free one starts ---
    const freeIdx = [...Array(10).keys()].map((i) => i + nextIdx).find((i) => eng.slotKind(i) === 'free');
    clock.t = eng.slotStart(freeIdx - 1) + 5000; await eng.tick();                     // the minutes in between were empty and nobody was waiting
    { const r = await A.call('POST', '/api/queue', { recordingId: ra.id }); assert.equal(r.ok, true); assert.equal(r.position, 1); }
    await until(() => A.last.next.idx === freeIdx && A.last.next.upNext, 3000, 'free is next');
    assert.equal(A.last.next.kind, 'free'); assert.equal(A.last.next.auction, undefined); assert.equal(A.last.next.upNext.name, 'אלה');
    clock.t = eng.slotStart(freeIdx) + 1000; await eng.tick(); await until(() => A.last.now.idx === freeIdx && A.last.now.status === 'live', 3000, 'free minute live');
    assert.equal(A.last.now.outcome, 'free'); assert.equal(A.last.now.priceCents, 0); assert.equal(A.last.now.speaker.name, 'אלה');
    assert.equal(A.last.next.kind, 'paid'); assert.equal(A.last.next.auction.topCents, null);
    const results = await until(() => B.events.find((e) => e.ev === 'results'), 3000, 'B results'); assert.equal(results.d.slotIdx, slotB); assert.equal(results.d.reactions.agree, 1);
  } finally { cl.forEach((c) => c.stop()); await app.close(); }
});
