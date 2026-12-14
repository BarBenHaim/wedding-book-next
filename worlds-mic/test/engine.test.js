import test from 'node:test';
import assert from 'node:assert/strict';
import { make, S } from './helpers.js';
import { MockModeration } from '../server/moderation.js';

const cents = (env) => Object.fromEntries(Object.entries(env.payments.capturedByUser()).map(([k, v]) => [k, v.cents]));

test('A bids $3, B bids $4: only B is charged, both clients see the same broadcast, next auction restarts at $1', async () => {
  const env = make(); const { engine } = env;
  const A = await env.speaker('אנה'), B = await env.speaker('בן');
  await env.advance(0);                                  // slot 0 settles empty
  assert.equal(engine.snapshot().now.status, 'empty');
  const target = engine.auctionSlotIdx(); assert.equal(target, 1);
  assert.equal((await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 300 })).ok, true);
  const rb = await engine.placeBid(B.id, { recordingId: B.rec, amountCents: 400 });
  assert.equal(rb.ok, true);
  let snapA = engine.snapshot(A.id), snapB = engine.snapshot(B.id);
  assert.equal(snapA.next.auction.topCents, 400); assert.equal(snapA.next.auction.leading, false); assert.equal(snapA.next.auction.myBid.status, 'outbid');
  assert.equal(snapB.next.auction.leading, true); assert.equal(snapB.next.auction.minNextCents, 500);
  // the bell
  await env.advanceTo(env.slotStart(1) + 23_000);        // someone joins 23s into the broadcast
  snapA = engine.snapshot(A.id); snapB = engine.snapshot(B.id);
  for (const s of [snapA, snapB]) {
    assert.equal(s.now.idx, 1); assert.equal(s.now.status, 'live'); assert.equal(s.now.speaker.id, B.id);
    assert.equal(s.now.priceCents, 400); assert.equal(s.now.outcome, 'sold'); assert.equal(s.now.recording.id, B.rec);
    assert.equal(s.serverNow - s.now.startsAt, 23_000);   // same point in time for everyone
    assert.equal(s.next.auction.topCents, null); assert.equal(s.next.auction.minNextCents, 100); assert.equal(s.next.auction.bids, 0);   // new auction at $1
  }
  assert.equal(snapA.now.startsAt, snapB.now.startsAt);
  assert.deepEqual(cents(env), { [B.id]: 400 });          // only B paid, once
  const states = env.db.prepare('SELECT user_id, state FROM mock_payments ORDER BY created_ms, ref').all();
  assert.equal(states.find((x) => x.user_id === A.id).state, 'released');
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM charges').get().n, 1);
  assert.deepEqual(engine.snapshot().record && { c: engine.snapshot().record.cents, n: engine.snapshot().record.name }, { c: 400, n: 'בן' });
  // ticking again never charges twice
  await env.advance(1000); await env.advance(1000);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM charges').get().n, 1);
  // the recording that won was consumed; the loser's recording is still approved and reusable
  assert.equal(engine.recording(B.rec).status, 'aired'); assert.equal(engine.recording(A.rec).status, 'approved');
});

test('bid rules: whole dollars, minimum raise, not against yourself, cap', async () => {
  const env = make(); const { engine } = env; const A = await env.speaker('A'), B = await env.speaker('B'); await env.advance(0);
  assert.equal((await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 50 })).code, 'bad_amount');
  assert.equal((await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 150 })).code, 'bad_amount');
  assert.equal((await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 0 })).code, 'bad_amount');
  assert.equal((await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 100 })).ok, true);   // opens at $1
  assert.equal((await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 300 })).code, 'already_leading');
  const low = await engine.placeBid(B.id, { recordingId: B.rec, amountCents: 100 }); assert.equal(low.code, 'too_low'); assert.equal(low.minNext, 200);
  assert.equal((await engine.placeBid(B.id, { recordingId: B.rec, amountCents: 99900000 })).code, 'too_high');
  assert.equal((await engine.placeBid(B.id, { recordingId: B.rec, amountCents: 200 })).ok, true);
  assert.equal((await engine.placeBid(B.id, { recordingId: A.rec, amountCents: 900 })).code, 'not_found');     // someone else's recording
});

test('free minute: the 5th slot belongs to the queue, no bid button, the auction for the next paid minute opens on its start', async () => {
  const env = make({ freeEvery: 3 }); const { engine } = env;                 // slots 2, 5, 8 ... are free
  const [P, Q1, Q2] = [await env.speaker('פ'), await env.speaker('ק1'), await env.speaker('ק2')];
  await env.advance(0);                                                         // slot 0
  assert.equal((await engine.joinFreeQueue(Q1.id, Q1.rec)).position, 1);
  assert.equal((await engine.joinFreeQueue(Q2.id, Q2.rec)).position, 2);
  await engine.placeBid(P.id, { recordingId: P.rec, amountCents: 200 });
  await env.advanceTo(env.slotStart(1) + 5000);                                 // slot 1 live (P), next slot (2) is free
  assert.equal(engine.snapshot(P.id).now.speaker.id, P.id);
  const sn = engine.snapshot(Q1.id);
  assert.equal(sn.next.kind, 'free'); assert.equal(sn.next.auction, undefined); assert.equal(sn.next.upNext.name, 'ק1');
  assert.equal(sn.me.queue.position, 1); assert.equal(sn.me.queue.etaMs, env.slotStart(2)); assert.equal(engine.snapshot(Q2.id).me.queue.etaMs, env.slotStart(5));
  assert.equal((await engine.placeBid(Q2.id, { recordingId: Q2.rec, amountCents: 900 })).code, 'next_is_free');
  await env.advanceTo(env.slotStart(2) + 1000);                                 // free minute begins
  const s2 = engine.snapshot(Q1.id);
  assert.equal(s2.now.kind, 'free'); assert.equal(s2.now.speaker.id, Q1.id); assert.equal(s2.now.outcome, 'free'); assert.equal(s2.now.priceCents, 0);
  assert.equal(s2.next.kind, 'paid'); assert.equal(s2.next.auction.minNextCents, 100);        // auction for the paid minute after it is open now
  assert.equal(s2.me.queue.position, null);
  assert.equal(engine.snapshot(Q2.id).me.queue.position, 1);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM charges WHERE slot_idx=2').get().n, 0);
  assert.equal((await engine.placeBid(Q2.id, { recordingId: Q2.rec, amountCents: 100 })).ok, true);   // Q2 can now bid for slot 3 with the same approved recording
});

test('recording gate: rejected and pending recordings can neither bid nor queue; editing the title re-checks', async () => {
  let release; const slow = { kind: 'slow', questionOk: async () => true, run: () => new Promise((r) => { release = () => r({ ok: true, transcript: '', language: 'he', topics: [] }); }) };
  const env = make({ moderation: slow }); const { engine } = env;
  const A = await env.speaker('A', { approved: false }); await env.advance(0);
  assert.equal(engine.myRecordings(A.id)[0].status, 'pending');
  assert.equal((await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 100 })).code, 'not_approved');
  assert.equal(engine.joinFreeQueue(A.id, A.rec).code, 'not_approved');
  release(); await env.flush();
  assert.equal(engine.recording(A.rec).status, 'approved');

  const env2 = make(); const e2 = env2.engine;
  const R = await env2.speaker('R', { title: 'משהו מעניין [reject]' }); await env2.advance(0);
  const v = e2.myRecordings(R.id)[0]; assert.equal(v.status, 'rejected'); assert.ok(v.reason.length > 5);
  assert.equal((await e2.placeBid(R.id, { recordingId: R.rec, amountCents: 100 })).code, 'not_approved');
  assert.equal(e2.joinFreeQueue(R.id, R.rec).code, 'not_approved');
  assert.equal(e2.retitleRecording(R.id, R.rec, 'כותרת חדשה ונקייה').ok, true); await env2.flush();
  assert.equal(e2.recording(R.rec).status, 'approved');
  assert.equal((await e2.placeBid(R.id, { recordingId: R.rec, amountCents: 100 })).ok, true);
});

test('moderation heuristics: hostile text, off-topic transcript, silence', async () => {
  const m = new MockModeration(); const base = { duration_ms: 20000, size_bytes: 50000, title: 'על הלימון במרפסת שלי' };
  assert.equal((await m.run({ ...base, hint_transcript: 'אני ארצח אותך' })).ok, false);
  assert.equal((await m.run({ ...base, hint_transcript: 'היום קניתי מכונית חדשה והיא מהירה מאוד כמו הרוח' })).ok, false);
  assert.equal((await m.run({ ...base, hint_transcript: 'הלימון במרפסת שלי גדל לאט, שלוש שנים' })).ok, true);
  assert.equal((await m.run({ ...base, size_bytes: 300 })).ok, false);
  assert.equal((await m.run({ ...base, duration_ms: 900 })).ok, false);
});

test('two bids for the same amount at the same instant: exactly one wins, the other hold is released', async () => {
  for (const [da, db_] of [[0, 0], [30, 5]]) {
    const env = make({ payDelay: da }); const { engine } = env; const A = await env.speaker('A'), B = await env.speaker('B'); await env.advance(0);
    const [ra, rb] = await Promise.all([engine.placeBid(A.id, { recordingId: A.rec, amountCents: 400 }), engine.placeBid(B.id, { recordingId: B.rec, amountCents: 400 })]);
    assert.equal([ra, rb].filter((r) => r.ok).length, 1, JSON.stringify([ra, rb]));
    const loser = [ra, rb].find((r) => !r.ok); assert.equal(loser.code, 'outbid_now'); assert.equal(loser.minNext, 500);
    assert.equal(env.db.prepare("SELECT COUNT(*) n FROM bids WHERE status='active'").get().n, 1);
    await env.advanceTo(env.slotStart(1) + 1);
    assert.equal(Object.keys(env.payments.capturedByUser()).length, 1);
    assert.equal(env.db.prepare("SELECT COUNT(*) n FROM mock_payments WHERE state='authorized'").get().n, 0);   // nothing left hanging
  }
});

test('a bid sent in the last millisecond counts even if the bank answers after the bell; one that is too slow is refused and released', async () => {
  const env = make({ payDelay: 60, graceMs: 2000 }); const { engine } = env; const A = await env.speaker('A'), B = await env.speaker('B'); await env.advance(0);
  await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 300 });
  env.clock.t = env.slotStart(1) - 1;
  const late = engine.placeBid(B.id, { recordingId: B.rec, amountCents: 700 });        // sent 1ms before the bell
  env.clock.t = env.slotStart(1) + 1;
  await engine.tick();                                                                   // bell: settlement waits for the in-flight authorisation
  assert.equal((await late).ok, true);
  assert.equal(engine.snapshot().now.speaker.id, B.id); assert.equal(engine.snapshot().now.priceCents, 700);
  assert.deepEqual(cents(env), { [B.id]: 700 });

  const env2 = make({ payDelay: 300, graceMs: 20 }); const e2 = env2.engine; const C = await env2.speaker('C'), D = await env2.speaker('D'); await env2.advance(0);
  await e2.placeBid(C.id, { recordingId: C.rec, amountCents: 200 }).then((r) => assert.equal(r.ok, true));
  env2.clock.t = env2.slotStart(1) - 1;
  const tooSlow = e2.placeBid(D.id, { recordingId: D.rec, amountCents: 500 });
  env2.clock.t = env2.slotStart(1) + 1; await e2.tick();                                // grace (20ms) < bank latency (300ms)
  const r = await tooSlow; assert.equal(r.code, 'auction_closed');
  assert.equal(e2.snapshot().now.speaker.id, C.id);
  assert.deepEqual(Object.fromEntries(Object.entries(env2.payments.capturedByUser()).map(([k, v]) => [k, v.cents])), { [C.id]: 200 });
  assert.equal(env2.db.prepare("SELECT COUNT(*) n FROM mock_payments WHERE state='authorized'").get().n, 0);
});

test('payment failures: declined card cannot bid; capture failure falls to the next bidder; nobody is charged for air that did not happen', async () => {
  const env = make(); const { engine } = env;
  const bad = await env.speaker('נדחה', { card: 'declined' }), flaky = await env.speaker('נכשל', { card: 'capture_fail' }), good = await env.speaker('תקין'), nocard = await env.speaker('בלי', { card: null });
  await env.advance(0);
  assert.equal((await engine.placeBid(bad.id, { recordingId: bad.rec, amountCents: 100 })).code, 'card_declined');
  assert.equal((await engine.placeBid(nocard.id, { recordingId: nocard.rec, amountCents: 100 })).code, 'need_card');
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM bids WHERE status='active'").get().n, 0);
  assert.equal((await engine.placeBid(good.id, { recordingId: good.rec, amountCents: 200 })).ok, true);
  assert.equal((await engine.placeBid(flaky.id, { recordingId: flaky.rec, amountCents: 600 })).ok, true);   // leads, authorises fine
  const waiting = await env.speaker('ממתין'); engine.joinFreeQueue(waiting.id, waiting.rec);
  await env.advanceTo(env.slotStart(1) + 1);
  const s = engine.snapshot();                                      // capture failed: nobody is charged, the free speaker is given the minute
  assert.equal(s.now.speaker.id, waiting.id); assert.equal(s.now.outcome, 'fallback_free'); assert.equal(s.now.priceCents, 0);
  assert.deepEqual(cents(env), {});
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM mock_payments WHERE state='authorized'").get().n, 0);
  assert.ok(env.db.prepare("SELECT 1 FROM notifications WHERE user_id=? AND kind='payment_failed'").get(flaky.id));

  // catch-up after downtime: a slot that is already over is skipped, holds released, no charge
  const e2 = make(); const X = await e2.speaker('X'); await e2.advance(0);
  await e2.engine.placeBid(X.id, { recordingId: X.rec, amountCents: 900 });
  await e2.advanceTo(e2.slotStart(4) + 500);                       // server was "down" through slots 1-3
  assert.equal(e2.engine.slot(1).outcome, 'skipped'); assert.deepEqual(e2.payments.capturedByUser(), {});
  assert.equal(e2.db.prepare("SELECT COUNT(*) n FROM mock_payments WHERE state='authorized'").get().n, 0);
});

test('empty auction: free speaker may take a paid slot; with nobody ready the mic is free', async () => {
  const env = make({ freeEvery: 5 }); const { engine } = env; const F = await env.speaker('חינמי'); await env.advance(0);
  await env.advanceTo(env.slotStart(1) + 100);
  assert.equal(engine.snapshot().now.status, 'empty'); assert.equal(engine.snapshot().now.speaker, null);
  engine.joinFreeQueue(F.id, F.rec);
  await env.advanceTo(env.slotStart(2) + 100);                      // no bidders on slot 2, but F is ready
  const s = engine.snapshot(); assert.equal(s.now.speaker.id, F.id); assert.equal(s.now.outcome, 'fallback_free'); assert.equal(s.now.priceCents, 0);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM charges').get().n, 0);
});

test('reactions stay with the broadcast they were made on, even if the speaker changed a moment ago', async () => {
  const env = make(); const { engine } = env; const A = await env.speaker('A'), B = await env.speaker('B'), L = engine.createUser().id; await env.advance(0);
  await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 100 });
  await env.advanceTo(env.slotStart(1) + 30_000);
  await engine.placeBid(B.id, { recordingId: B.rec, amountCents: 100 });
  await env.advanceTo(env.slotStart(2) + 2_000);                    // B's slot just began
  const r = engine.react(L, 1, 'interested'); assert.equal(r.ok, true);   // the tap belongs to slot 1 (A)
  assert.equal(engine.reactionCounts(1).interested, 1); assert.equal(engine.reactionCounts(2).interested, 0);
  engine.react(L, 1, 'agree'); engine.react(L, 1, 'disagree');
  assert.deepEqual(engine.myReactions(L, 1).sort(), ['disagree', 'interested']);     // agree/disagree are exclusive
  assert.equal(engine.react(L, 1, 'interested', false).ok, true); assert.equal(engine.reactionCounts(1).interested, 0);
  assert.equal(engine.react(L, 2, 'agree').ok, true); assert.equal(engine.reactionCounts(2).agree, 1);
  await env.advance(S * 3); assert.equal(engine.react(L, 1, 'more').code, 'too_late');
  assert.equal(engine.react(L, 1, 'bogus').code, 'bad_type');
});

test('speaker results, ratings (separate from agree/disagree) and follow-from-broadcast', async () => {
  const env = make(); const { engine } = env; const A = await env.speaker('A'), B = await env.speaker('B'); const L1 = engine.createUser().id, L2 = engine.createUser().id; await env.advance(0);
  await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 100 });
  await env.advanceTo(env.slotStart(1) + 10_000);
  for (const L of [L1, L2]) assert.equal(engine.heartbeat(L, 1).ok, true);
  engine.react(L1, 1, 'disagree'); assert.equal(engine.follow(L1, A.id, true, 1).followers, 1);
  assert.equal(engine.rate(L1, 1, 5).code, 'bad_time');             // can't rate mid-broadcast
  const got = []; engine.on((e) => { if (e.type === 'user' && e.event === 'results') got.push(e); });
  await env.advanceTo(env.slotStart(2) + 1000);
  const res = got.find((e) => e.userId === A.id).data; assert.equal(res.listeners, 2); assert.equal(res.reactions.disagree, 1); assert.equal(res.followsGained, 1);
  assert.equal(engine.rate(L1, 1, 5).ok, true); assert.equal(engine.rate(L2, 1, 3).ok, true);
  assert.equal(engine.rate(B.id, 1, 5).code, 'not_listener');
  const p = engine.speakerProfile(A.id, L1); assert.equal(p.rating, 4); assert.equal(p.followers, 1); assert.equal(p.wins, 1); assert.equal(p.following, true); assert.equal(p.listens, 2);
});

test('record row: starts empty, shows the highest amount actually paid, ignores refunded, links to the profile', async () => {
  const env = make(); const { engine } = env; const A = await env.speaker('A'), B = await env.speaker('B'); await env.advance(0);
  assert.equal(engine.snapshot().record, null);
  await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 900 }); await engine.placeBid(B.id, { recordingId: B.rec, amountCents: 300 });
  await env.advanceTo(env.slotStart(1) + 1);
  assert.equal(engine.snapshot().record.cents, 900); assert.equal(engine.snapshot().record.userId, A.id);
  await engine.placeBid(B.id, { recordingId: B.rec, amountCents: 200 });
  await env.advanceTo(env.slotStart(2) + 1);                         // B pays 2, record stays 9
  assert.equal(engine.snapshot().record.cents, 900);
});

test('admin: stop and continue to the next speaker immediately; refund removes the payment and the record', async () => {
  const env = make(); const { engine } = env; const A = await env.speaker('A'), B = await env.speaker('B'); await env.advance(0);
  await engine.placeBid(A.id, { recordingId: A.rec, amountCents: 500 });
  await env.advanceTo(env.slotStart(1) + 10_000);
  await engine.placeBid(B.id, { recordingId: B.rec, amountCents: 100 });
  const L = engine.createUser().id; assert.equal(engine.report(L, 1, 'פוגעני').ok, true); assert.equal(engine.report(L, 1, 'שוב').duplicate, true);
  const r = await engine.adminStop({ refund: true });                // B was promised the next slot, which now starts at once
  assert.equal(r.ok, true);
  const s = engine.snapshot(); assert.equal(s.now.speaker.id, B.id); assert.equal(env.clock.t - s.now.startsAt, 0);
  assert.equal(engine.slot(1).stopped_ms, env.clock.t);
  assert.equal(engine.snapshot().record.cents, 100);                 // A's refunded $5 is not a record; B's $1 paid for the next minute is
  assert.equal(env.db.prepare("SELECT status FROM charges WHERE slot_idx=1").get().status, 'refunded');
  assert.equal(engine.recording(A.rec).status, 'removed');
});

test('notifications: followers, topic subscribers and daily-question subscribers hear when a match goes on air (once)', async () => {
  const pushed = []; const env = make({ notifier: { send: (ids, n) => pushed.push([ids, n]) } }); const { engine } = env;
  const dq = engine.dailyQuestion();
  const { id } = engine.createUser(); engine.setProfile(id, { name: 'מאיה', city: 'טוקיו' }); engine.setMockCard(id, 'ok');
  const rr = engine.createRecording(id, { title: 'למה אני עוזבת את העבודה', kind: 'daily', questionId: dq.id, durationMs: 20000, mime: 'audio/webm', file: 'x', sizeBytes: 9999 }); await env.flush();
  const F = engine.createUser().id, T = engine.createUser().id, Qs = engine.createUser().id, X = engine.createUser().id;
  engine.follow(F, id); engine.setTopics(T, ['קריירה']); engine.toggleQuestionSub(Qs, true);
  await env.advance(0); const bidRes = await engine.placeBid(id, { recordingId: rr.id, amountCents: 100 }); assert.equal(bidRes.ok, true, JSON.stringify(bidRes) + JSON.stringify(engine.recording(rr.id)));
  await env.advanceTo(env.slotStart(1) + 100);
  const onAir = pushed.find(([, n]) => n.kind === 'on_air'); assert.deepEqual([...onAir[0]].sort(), [F, T, Qs].sort());
  assert.match(onAir[1].title, /מאיה מטוקיו עכשיו על המיקרופון/); assert.equal(onAir[1].body, 'למה אני עוזבת את העבודה'); assert.equal(onAir[1].url, '/?slot=1');
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND kind='on_air'").get(X).n, 0);
  assert.equal(engine.snapshot(Qs).now.recording.question, dq.text); assert.equal(engine.snapshot(Qs).question.answered, 1);
  assert.equal(env.db.prepare('SELECT notified FROM question_subs WHERE user_id=?').get(Qs).notified, 1);
});

test('queue-only mode (freeEvery 1): approved voices get in line by themselves, in order, and each takes one minute', async () => {
  const env = make({ freeEvery: 1 }); const { engine } = env;
  const A = await env.speaker('אלה'); const B = await env.speaker('בועז');
  assert.equal(engine.queueInfo(A.id).position, 1); assert.equal(engine.queueInfo(B.id).position, 2);       // joined without any extra tap, first come first served
  const list = engine.snapshot(B.id).queue; assert.equal(list.total, 2); assert.equal(list.items[1].mine, true); assert.equal(list.items[0].name, 'אלה');
  assert.ok(list.items[0].etaMs && list.items[1].etaMs > list.items[0].etaMs);
  await env.advance(0);                                                                                    // the minute that is running settles: first in line takes it
  assert.equal(engine.snapshot().now.speaker.id, A.id); assert.equal(engine.snapshot().now.priceCents, 0);
  await env.advanceTo(env.slotStart(env.engine.idxAt() + 1) + 100);
  assert.equal(engine.snapshot().now.speaker.id, B.id);
  assert.equal(engine.snapshot().queue.total, 0);
  await env.advanceTo(env.slotStart(env.engine.idxAt() + 1) + 100); assert.equal(engine.snapshot().now.status, 'empty');   // nobody waiting: the mic is free
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM charges').get().n, 0);
});

test('queue-only mode: real people go before demo voices, whenever they arrive', async () => {
  const env = make({ freeEvery: 1 }); const { engine, db } = env;
  const D = await env.speaker('דמו'); db.prepare('UPDATE users SET is_demo=1 WHERE id=?').run(D.id);
  const R = await env.speaker('אמיתי'); env.clock.t += 5000;
  assert.equal(engine.queueInfo(R.id).position, 1); assert.equal(engine.queueInfo(D.id).position, 2);
});

test('question of the day: people with a name can comment; empty, long, abusive and repeated comments are refused; only the author can delete', async () => {
  const env = make(); const { engine } = env;
  const a = engine.createUser().id, b = engine.createUser().id;
  assert.equal((await engine.addQuestionComment(a, 'שלום לכולם')).code, 'need_profile');
  engine.setProfile(a, { name: 'דנה', city: 'חיפה' }); engine.setProfile(b, { name: 'רון', city: '' });
  assert.equal((await engine.addQuestionComment(a, ' ')).code, 'too_short');
  assert.equal((await engine.addQuestionComment(a, 'x'.repeat(281))).code, 'too_long');
  assert.equal((await engine.addQuestionComment(a, 'I am going to kill you')).code, 'unsafe');
  assert.equal((await engine.addQuestionComment(a, 'תשובה יפה ומעניינת')).ok, true);
  assert.equal((await engine.addQuestionComment(a, 'תשובה יפה ומעניינת')).code, 'duplicate');
  assert.equal((await engine.addQuestionComment(b, 'גם אני חושב ככה')).ok, true);
  const list = engine.questionComments(b).items;
  assert.deepEqual(list.map((c) => [c.user.name, c.mine]), [['רון', true], ['דנה', false]]);   // newest first
  assert.equal(engine.snapshot(b).question.comments, 2);
  assert.equal(engine.deleteQuestionComment(b, list[1].id).ok, false);                           // not yours
  assert.equal(engine.deleteQuestionComment(b, list[0].id).ok, true);
  assert.equal(engine.snapshot(b).question.comments, 1);
});


test('a speaker can pick what the recording is about; the check adds what it heard, and a join button replaces the automatic line', async () => {
  const env = make({ freeEvery: 1 }); const { engine, db } = env;
  const { id } = engine.createUser(); engine.setProfile(id, { name: 'דנה', city: 'חיפה' });
  const { TOPICS: T } = await import('../server/config.js');
  const r = engine.createRecording(id, { title: 'סיפור על העיר שלי', durationMs: 20000, mime: 'audio/webm', file: 'x', sizeBytes: 9999, topics: [T[0], 'לא-נושא', T[1], T[0], T[2], T[3]], manualJoin: true });
  assert.ok(r.ok); await env.flush();
  const row = db.prepare('SELECT * FROM recordings WHERE id=?').get(r.id);
  assert.equal(row.status, 'approved');
  const topics = JSON.parse(row.topics_json); assert.deepEqual(topics.slice(0, 3), [T[0], T[1], T[2]].slice(0, topics.length)); assert.ok(topics.length <= 3 && !topics.includes('לא-נושא'));
  assert.ok(!engine.queueInfo(id)?.position, 'not in line until the button is pressed');
  const j = engine.joinFreeQueue(id, r.id); assert.ok(j.ok); assert.equal(j.position, 1);
});

test('recent broadcasts: newest first, only what has gone on air, and never from someone the viewer blocked', async () => {
  const env = make({ freeEvery: 1 }); const { engine } = env;
  const A = await env.speaker('אביב'); const B = await env.speaker('בני');
  engine.joinFreeQueue(A.id, A.rec); engine.joinFreeQueue(B.id, B.rec);
  await env.advanceTo(env.slotStart(engine.currentIdx?.() ?? 0) + 1000); await env.advance(S + 1000); await env.advance(S + 1000);
  const viewer = engine.createUser().id;
  const all = engine.recentBroadcasts(viewer); assert.ok(all.length >= 1); assert.ok(all.every((x) => x.recId && x.speaker?.name));
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].slotIdx > all[i].slotIdx, 'newest first');
  engine.block(viewer, all[0].speaker.id, true);
  assert.ok(!engine.recentBroadcasts(viewer).some((x) => x.speaker.id === all[0].speaker.id), 'blocked speakers are hidden');
  const prof = engine.speakerProfile(all[0].speaker.id, viewer); assert.ok(prof.recent.every((r) => r.recId));
});
