// Builds the answer of /api/admin/people for a handful of INVENTED leads in every state of the lead review,
// with the real rules (lib/people.js). It touches no database, sends nothing and calls no model, so the
// customers screen can be looked at without any real lead.
//
//   npx vite-node -c vitest.config.mjs scripts/lead-review-fixture.mjs [out.json]
//
// Then, in the browser pane on /admin/customers (signed in as the super admin), paste the snippet it prints
// into the console BEFORE the list loads (or reload with it in place): it answers the people request from the
// file and leaves every other request alone. The clock is fixed (Tuesday 22.12.2026, 08:00 in Israel), so
// the labels always read the same.

import fs from 'node:fs'
import path from 'node:path'
import { buildPeople } from '@/lib/people'

const H = 3_600_000
const DAY = 24 * H
const NOW = Date.parse('2026-12-22T06:00:00Z')
const TODAY = '2026-12-22'
const LAST = NOW - 2 * DAY

const plan = (extra = {}) => ({
    standing: 'שאל על המחיר וקיבל הצעה, מאז שקט', matters: 'שהספר יגיע לפני האירוע', blocker: 'לא ידוע', decision: 'send',
    whenMs: null, why: 'עבר יום ויום בלי תגובה, אפשר לבדוק שהכול ברור', message: 'שלום, רציתי לבדוק אם נשארו שאלות על הספר. אשמח לעזור.',
    ownerQuestion: '', blockedMessage: '', status: 'planned', stale: false, handoff: false, fallback: false,
    plannedAtMs: NOW - 4 * H, createdAtMs: NOW - 4 * H, basedOnInboundMs: LAST, ...extra,
})
const lead = (n, name, extra = {}) => ({
    phone: `97250111000${n}`, stage: 'engaged', profileName: name, eventType: 'bar_mitzvah', eventDate: '2027-03-10', lastInboundAt: LAST,
    createdAt: NOW - 20 * DAY, turns: [{ role: 'user', text: 'שלום, כמה זה עולה?' }, { role: 'assistant', text: 'היי, ההצעה אצלנו' }], ...extra,
})

const leads = [
    lead(1, 'ליד לדוגמה: יוצא ב-09:30', { review: plan() }),
    lead(2, 'ליד לדוגמה: יוצא ב-17:30', { review: plan({ plannedAtMs: NOW - H, createdAtMs: NOW - H }) }),
    lead(3, 'ליד לדוגמה: מחכה לאישור', { review: plan({ status: 'needs_approval', fallback: true }), lastInboundAt: NOW - 25 * DAY }),
    lead(4, 'ליד לדוגמה: שאלה אליך', {
        review: plan({ decision: 'wait', status: 'none', message: '', ownerQuestion: 'האם אקספרס עוד מספיק לתאריך של האירוע?', why: 'לא בטוח מה אפשר להבטיח' }),
    }),
    lead(5, 'ליד לדוגמה: סקירה שלא נקראה', { review: plan({ decision: 'owner', status: 'none', message: '', why: 'unreadable', standing: '' }) }),
    lead(6, 'ליד לדוגמה: מחכה עד 28.12', { review: plan({ decision: 'wait', status: 'none', message: '', whenMs: Date.parse('2026-12-27T22:30:00Z'), why: 'אמר שיחזור אחרי החגים' }) }),
    lead(7, 'ליד לדוגמה: נסגר', { review: plan({ decision: 'close', status: 'none', message: '', why: 'ביקש לא להמשיך' }) }),
    lead(8, 'ליד לדוגמה: אני מטפל', { review: plan(), reviewHold: { sinceMs: NOW - 3 * H } }),
    lead(9, 'ליד לדוגמה: עוד לא נסקר'),
    lead(0, 'ליד לדוגמה: נשלחה הודעה', {
        review: plan({ status: 'sent', sentAtMs: NOW - 2 * H, whenMs: Date.parse('2026-12-24T08:00:00Z'), message: '' }),
        reviewSends: [{ atMs: NOW - 2 * H, kind: 'template' }],
    }),
    { ...lead(1, 'ליד לדוגמה: מועד מעקב'), phone: '972501110011', followUpAt: TODAY },
    { ...lead(1, 'ליד לדוגמה: השליחה לא אושרה'), phone: '972501110012', review: plan({ status: 'failed', sendError: 'UNCONFIRMED' }) },
]

const { rows, counts } = buildPeople({
    today: TODAY, nowMs: NOW, books: [], leads, drafts: [], samples: [], reviewSettings: { mode: 'send', templateTested: true, allowFallback: false, sinceMs: NOW - 10 * DAY },
})
const body = { today: TODAY, rows, counts, drafts: [], samples: [], unread: [] }
const out = path.resolve(process.argv[2] || '.superpowers/sdd/2026-12-22-lead-management/task-7-fixture.json')
fs.writeFileSync(out, JSON.stringify(body, null, 2))

console.log(`wrote ${rows.length} invented rows to ${out}`)
console.log('\nPaste into the browser console on /admin/customers before it loads the list:\n')
console.log(`(() => { const data = ${JSON.stringify(body)}; const real = window.fetch.bind(window); `
    + 'window.fetch = (url, init) => (String(url).includes(\'/api/admin/people\') ? Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { \'Content-Type\': \'application/json\' } })) : real(url, init)); })()')
