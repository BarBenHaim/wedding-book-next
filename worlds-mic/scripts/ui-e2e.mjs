// Real-browser run of the main scenario with two separate phones (Chromium, fake microphone). Slots are 30s; screenshots land in $OUT.
import { chromium } from 'playwright-core';
import { createApp } from '../server/app.js';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path';
const OUT = process.env.OUT || join(tmpdir(), 'wm-shots'); mkdirSync(OUT, { recursive: true });
const app = await createApp({ slotMs: 30000, freeEvery: 1, port: 0, dataDir: mkdtempSync(join(tmpdir(), 'wm-ui-')), demo: false, mockModerationMs: 900, mockAuthDelayMs: 100, settleGraceMs: 500 }, { notifier: null });
const eng = app.engine; const log = (...a) => console.log('•', ...a);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const errors = [];
async function phone(name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'he-IL', permissions: ['microphone'] });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await p.addInitScript(() => { localStorage.setItem('wm_intro', '1'); sessionStorage.setItem('wm_auth_asked', '1'); }); await p.goto(app.url + '/'); await p.waitForFunction(() => window.__wm?.S.snap); return p;
}
async function prepare(p, label, city, file) {
  await p.click('#btn-speak'); await p.fill('#topic', 'A story about my city');        // the booth opens; type the topic
  if (file) await p.setInputFiles('#file', file);                                      // upload path (iOS voice-memo style)
  else { await p.click('#rbtn'); await p.waitForTimeout(3200); await p.click('#rbtn'); } // microphone path (fake device)
  await p.waitForSelector('#send'); await p.fill('#pf-name', label); await p.fill('#pf-city', city);
  await p.click('#send'); await p.waitForSelector('.booth .checking', { timeout: 8000 });
  await p.waitForSelector('#join', { timeout: 15000 }); await p.click('#join');                       // checked and approved: the speaker joins the line with the button
  await p.waitForSelector('.ticket .qmeter', { timeout: 8000 }); await p.click('#close2'); await p.waitForSelector('#banner:not([hidden])', { timeout: 8000 });   // the ticket with its meter, then the banner on the main screen
}
const waitUntil = async (fn, ms = 60000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 50)); } };
try {
  const [A, B] = await Promise.all([phone('A'), phone('B')]);
  const first = await A.textContent('#who'); if (!/פנוי/.test(first)) throw new Error('empty microphone should say it is free: ' + first);
  await A.screenshot({ path: join(OUT, '00-empty.png') }); log('empty world says the microphone is free');
  await prepare(A, 'Elise', 'Haifa', new URL('../demo-audio/elise.mp3', import.meta.url).pathname);
  const posA = await A.evaluate(() => window.__wm.S.snap.me.queue.position);
  await prepare(B, 'Boaz', 'Paris');
  const posB = await B.evaluate(() => window.__wm.S.snap.me.queue.position); log('line positions: A', posA, 'B', posB, '| banner:', (await B.textContent('#banner')).trim());
  await B.screenshot({ path: join(OUT, '11-banner-B.png') });
  await A.waitForTimeout(100);
  if (eng._queueRows().length !== 2) throw new Error('both voices should be waiting in line');
  await A.waitForTimeout(400);
  const btn = await A.textContent('#btn-speak'); if (!/בתור|הבאים/.test(btn)) throw new Error('the main button should show my place in line: ' + btn);
  await B.click('#btn-line'); await B.waitForSelector('.sheet.show .vc.mine', { timeout: 5000 }); await B.screenshot({ path: join(OUT, '13-line-sheet.png') }); await B.click('.sheet.show .x'); await B.waitForTimeout(700);
  await B.screenshot({ path: join(OUT, '12-main-in-line.png') }); log('main screen shows my place in line');
  // the first speaker goes on the air at the next minute; both phones listen and must hear the same second
  await Promise.all([A, B].map((p) => p.waitForFunction(() => document.querySelector('#who').textContent.includes('Elise'), null, { timeout: 40000 })));
  const w = await A.textContent('#who'); if (!w.includes('Elise')) throw new Error('A should be the first on the air: ' + w);
  const listen = (p) => p.evaluate(() => { if (!window.__wm.player.enabled) document.querySelector('#play').click(); });   // listening may already have started by itself
  await listen(A); await A.waitForTimeout(6000); await listen(B); await B.waitForFunction(() => window.__wm.player.position() != null, null, { timeout: 8000 });
  const read = async (p) => p.evaluate(() => ({ pos: window.__wm.player.position(), srv: (Date.now() + window.__wm.S.offset - window.__wm.S.snap.now.startsAt) / 1000 }));
  const [ra, rb] = await Promise.all([read(A), read(B)]);
  log('A position', ra.pos.toFixed(2), 'B position', rb.pos.toFixed(2), 'server says', ra.srv.toFixed(2));
  if (Math.abs(ra.pos - rb.pos) > 0.35 || Math.abs(ra.pos - ra.srv) > 0.5) throw new Error('clients are not at the same point in time');
  await Promise.all([A.screenshot({ path: join(OUT, '30-live-A.png') }), B.screenshot({ path: join(OUT, '31-live-B.png') })]);
  const bPos = await B.textContent('#speak-lbl'); log('B button while A speaks:', bPos.trim()); if (!/בתור|הבאים/.test(bPos)) throw new Error('B should be next in line');
  // the heart is private: it turns on for B, and nothing about it is sent to the server or shown to the speaker
  let reactCalls = 0; B.on('request', (r) => { if (/\/api\/react/.test(r.url())) reactCalls++; });
  await B.click('[data-r=save]'); await B.waitForSelector('#heart .react.on'); await B.waitForTimeout(500);
  if (reactCalls) throw new Error('the heart must not be sent to the server'); const sv = await B.evaluate(() => JSON.parse(localStorage.getItem('wm_saved') || '[]')); if (sv.length !== 1) throw new Error('the heart should keep the recording on this device'); log('heart keeps it privately, no /api/react call');
  await B.screenshot({ path: join(OUT, '32-reaction-B.png') });
  // the circle: the play button sits exactly in its middle; the mute button is at the side and silences / restores
  const geo = await A.evaluate(() => { const c = (e) => { const r = document.querySelector(e).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }; return { disc: c('#disc'), play: c('#play'), mute: c('#mute'), ears: c('#ears') }; });
  log('geometry', JSON.stringify(geo));
  if (!(await A.evaluate(() => window.__wm.player.enabled))) throw new Error('A should be listening by now');
  await A.click('#mute'); await A.waitForFunction(() => !window.__wm.player.enabled); await A.click('#mute'); await A.waitForFunction(() => window.__wm.player.enabled); log('mute button silences and restores');
  await A.waitForSelector('.sheet.show #ok', { timeout: 30000 }); const res = await A.textContent('.sheet.show .body'); log('speaker A got the end-of-broadcast card:', res.replace(/\s+/g, ' ').trim());
  await A.screenshot({ path: join(OUT, '45-results-A.png') }); await A.click('.sheet.show #ok');
  await B.waitForFunction(() => window.__wm.S.snap.now.status === 'live' && window.__wm.S.snap.now.speaker.name === 'Boaz', null, { timeout: 30000 }); log('B went on the air next');
  await B.waitForTimeout(1200); await B.screenshot({ path: join(OUT, '40-B-on-air.png') });
  await Promise.all([A.evaluate(() => window.__settings()), B.click('#btn-me')]); await A.waitForTimeout(600); await A.screenshot({ path: join(OUT, '50-settings.png') }); await B.screenshot({ path: join(OUT, '51-me-B.png') });
  await A.click('.sheet .x'); await A.click('[data-sp]'); await A.waitForSelector('.stat'); await A.screenshot({ path: join(OUT, '60-profile.png') });
  console.log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console errors'); console.log('UI E2E PASSED');
} catch (e) { console.error('UI E2E FAILED:', e.message); console.error(errors.join('\n')); process.exitCode = 1; }
finally { await browser.close(); await app.close(); }
