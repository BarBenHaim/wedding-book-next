// Real-browser run of the main scenario with two separate phones (Chromium, fake microphone). Slots are 30s; screenshots land in $OUT.
import { chromium } from 'playwright-core';
import { createApp } from '../server/app.js';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
const OUT = process.env.OUT || join(tmpdir(), 'wm-shots'); mkdirSync(OUT, { recursive: true });
const app = await createApp({ slotMs: 30000, freeEvery: 5, port: 0, dataDir: mkdtempSync(join(tmpdir(), 'wm-ui-')), demo: false, mockModerationMs: 900, mockAuthDelayMs: 100, settleGraceMs: 500 }, { notifier: null });
const eng = app.engine; const log = (...a) => console.log('•', ...a);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const errors = [];
async function phone(name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'he-IL', permissions: ['microphone'] });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await p.goto(app.url + '/'); await p.waitForFunction(() => window.__wm?.S.snap); return p;
}
async function prepare(p, label, title, city, file) {
  await p.click('#btn-speak'); await p.fill('#pf-name', label); await p.fill('#pf-city', city); await p.click('#pf-save');
  await p.click('#new-rec'); await p.fill('#title', title); await p.click('#go');
  if (file) await p.setInputFiles('#file', file);                                    // upload path (iOS voice-memo style)
  else { await p.click('#rbtn'); await p.waitForTimeout(3200); await p.click('#rbtn'); }   // microphone path (fake device)
  await p.waitForSelector('#send');
  await p.click('#send'); await p.waitForSelector('.status.pending'); await p.waitForSelector('.status.approved', { timeout: 15000 });
}
const waitUntil = async (fn, ms = 60000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 50)); } };
try {
  const [A, B] = await Promise.all([phone('A'), phone('B')]);
  await Promise.all([prepare(A, 'אלה', 'למה כולם צריכים להקשיב יותר', 'חיפה'), prepare(B, 'בועז', 'מה למדתי מלגור בפריז', 'פריז', new URL('../demo-audio/erez.mp3', import.meta.url).pathname)]);
  await A.screenshot({ path: join(OUT, '10-hub-approved-A.png') }); log('both recordings approved after the check');
  await Promise.all([A, B].map((p) => p.click('.sheet .x')));
  // line up with the start of a minute whose NEXT minute is a paid one, so there are ~25s to bid
  await waitUntil(() => { const c = eng.idxAt(); return eng.slotKind(c + 1) === 'paid' && eng.slotKind(c + 2) === 'paid' && eng.now() - eng.slotStart(c) < 1500; }, 150000);
  const target = eng.idxAt() + 1; log('auction open for slot', target);
  const bid = async (p, dollars) => {
    await p.click('#bid-btn'); if (await p.locator('.cards-pick [data-c=ok]').count()) { await p.click('[data-c=ok]'); }
    await p.waitForSelector('#place'); while (Number((await p.textContent('#amt')).replace(/[^\d]/g, '')) < dollars) await p.click('#up'); await p.click('#place'); await p.waitForSelector('.toast');
  };
  await bid(A, 3); await A.waitForTimeout(400); log('A bid $3'); await B.waitForFunction(() => document.querySelector('#next .v')?.textContent.includes('$3'));
  await B.screenshot({ path: join(OUT, '20-B-sees-A-leading.png') });
  await bid(B, 4); log('B bid $4'); await A.waitForFunction(() => /נעקפה|גבוהה/.test(document.querySelector('#next')?.textContent + document.querySelector('#toasts')?.textContent));
  await A.screenshot({ path: join(OUT, '21-A-outbid.png') });
  await waitUntil(() => eng.idxAt() === target, 40000);
  await Promise.all([A, B].map((p) => p.waitForFunction((t) => window.__wm.S.snap.now.idx === t && window.__wm.S.snap.now.status === 'live', target)));
  // a listener turns the switch on; B joins a bit later: both must be at the same point of the recording
  await A.click('#sw'); await A.waitForTimeout(8000); await B.click('#sw'); await B.waitForFunction(() => window.__wm.player.position() != null, null, { timeout: 8000 });
  const read = async (p) => p.evaluate(() => ({ pos: window.__wm.player.position(), srv: (window.__wm.S.snap.now ? (Date.now() + window.__wm.S.offset - window.__wm.S.snap.now.startsAt) / 1000 : 0) }));
  const [ra, rb] = await Promise.all([read(A), read(B)]);
  log('A position', ra.pos.toFixed(2), 'B position', rb.pos.toFixed(2), 'server says', ra.srv.toFixed(2));
  if (Math.abs(ra.pos - rb.pos) > 0.35 || Math.abs(ra.pos - ra.srv) > 0.5) throw new Error('clients are not at the same point in time');
  const who = await A.textContent('#who'); const chip = await A.textContent('#pchip'); const chipB = await B.textContent('#pchip');
  log('A sees:', who.trim(), '|', chip.trim(), '   B sees:', chipB.trim());
  if (!who.includes('בועז') || !/זכה ב.?\$4/.test(chip)) throw new Error('wrong winner display');
  await Promise.all([A.screenshot({ path: join(OUT, '30-live-A.png') }), B.screenshot({ path: join(OUT, '31-live-B.png') })]);
  const cap = Object.fromEntries(Object.entries(app.payments.capturedByUser()).map(([k, v]) => [k, v.cents])); log('captured charges:', JSON.stringify(cap));
  const Bid = await B.evaluate(() => window.__wm.S.userId); if (Object.keys(cap).length !== 1 || cap[Bid] !== 400) throw new Error('charges wrong');
  const nxt = await A.textContent('#next'); log('next auction card:', nxt.replace(/\s+/g, ' ').trim()); if (!nxt.includes('$1')) throw new Error('next auction did not reset to $1');
  await A.click('[data-r=agree]'); await A.waitForSelector('.react.on'); await A.screenshot({ path: join(OUT, '32-reaction-A.png') });
  // the handoff animation: wait for the minute to roll over
  await A.waitForFunction(() => document.querySelector('#device').classList.contains('handoff'), null, { timeout: 40000 }); log('handoff animation ran (lamp off, name swaps, lamp on)');
  await A.screenshot({ path: join(OUT, '40-handoff.png') });
  await A.waitForTimeout(1500); await A.screenshot({ path: join(OUT, '41-after-handoff.png') });
  const rate = await A.locator('.toast .stars').count(); log('rating prompt shown to the listener:', rate > 0);
  await B.waitForSelector('.sheet.show #ok', { timeout: 15000 }); const res = await B.textContent('.sheet.show .body'); log('speaker B got the end-of-broadcast card:', res.replace(/\s+/g, ' ').trim());
  await B.screenshot({ path: join(OUT, '45-results-B.png') }); await B.click('.sheet.show #ok'); await B.waitForTimeout(500);
  await Promise.all([A.click('#btn-bell'), B.click('#btn-me')]); await A.waitForTimeout(600); await A.screenshot({ path: join(OUT, '50-settings.png') }); await B.screenshot({ path: join(OUT, '51-hub-B.png') });
  await A.click('.sheet .x'); await A.click('[data-sp]'); await A.waitForSelector('.stat'); await A.screenshot({ path: join(OUT, '60-profile.png') });
  console.log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console errors'); console.log('UI E2E PASSED');
} catch (e) { console.error('UI E2E FAILED:', e.message); console.error(errors.join('\n')); process.exitCode = 1; }
finally { await browser.close(); await app.close(); }
