// PATCH /api/sales-agent/lead-review: the owner's five actions on a lead's review (hold, release, cancel,
// approve, answer). The route and the real actions run against a hand-rolled fake database, so the exact
// writes can be read back. Nothing here reaches a model, Firestore or WhatsApp, and nothing is sent to
// anyone. All numbers and texts are invented.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    verifyIdToken: vi.fn(),
    isSuperAdmin: vi.fn(),
    runLeadReviews: vi.fn(),
    db: { current: null },
}))
vi.mock('@/lib/firebaseAdmin', () => ({
    adminAuth: { verifyIdToken: mocks.verifyIdToken },
    get adminDb() { return mocks.db.current },
}))
vi.mock('@/lib/superAdmin', () => ({ isSuperAdmin: mocks.isSuperAdmin }))
// The release step reads handedToPerson from the same module; only the run itself is replaced.
vi.mock('@/lib/salesAgent/leadReviewRun', async importOriginal => ({ ...(await importOriginal()), runLeadReviews: mocks.runLeadReviews }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => 'del' } }))

import { PATCH } from '@/app/api/sales-agent/lead-review/route'
import { needsApproval, reviewNeeded } from '@/lib/salesAgent/leadReviewCore'
import { decideRelease } from '@/lib/salesAgent/leadReviewSend'

const MIN = 60 * 1000
const H = 60 * MIN
// Tuesday 09:30 in Israel.
const NOW = Date.parse('2026-12-01T09:30:00+02:00')
const PHONE = '972501110001'
const OTHER = '972501110002'
const MESSAGE = 'היי, רציתי לבדוק אם נשארה שאלה על הספר'
const GUIDANCE_PATH = 'admin_settings/leadReviewGuidance'
const SETTINGS_PATH = 'admin_settings/leadReview'

const lead = (review = {}, over = {}) => ({
    stage: 'offer_sent',
    lastInboundAt: NOW - 5 * H,
    turns: [
        { role: 'user', text: 'שלום, מעוניין בספר', at: NOW - 5 * H },
        { role: 'assistant', text: 'היי, אשמח לעזור', at: NOW - 5 * H + 5000 },
    ],
    review: {
        status: 'planned', decision: 'send', message: MESSAGE, whenMs: null, stale: false, handoff: false,
        fallback: false, basedOnInboundMs: NOW - 5 * H, plannedAtMs: NOW - 4 * H, createdAtMs: NOW - 4 * H,
        ownerQuestion: '', ...review,
    },
    ...over,
})

// Documents with dotted-path updates, transactions and nothing else: enough to read every write back.
function fakeDb(docs = {}) {
    const store = new Map(Object.entries(docs).map(([path, data]) => [path, structuredClone(data)]))
    const writes = []
    const snap = path => ({ exists: store.has(path), data: () => (store.has(path) ? structuredClone(store.get(path)) : undefined) })
    const update = (path, patch) => {
        if (!store.has(path)) throw new Error('missing document')
        writes.push({ op: 'update', path, payload: patch })
        const data = store.get(path)
        for (const [key, value] of Object.entries(patch)) {
            if (value === undefined) throw new Error(`undefined at ${key}`)
            const parts = key.split('.')
            let at = data
            for (const part of parts.slice(0, -1)) at = (at[part] ??= {})
            if (value === 'del') delete at[parts.at(-1)]
            else at[parts.at(-1)] = value
        }
    }
    const set = (path, value) => {
        writes.push({ op: 'set', path, payload: value })
        store.set(path, structuredClone(value))
    }
    const ref = (collection, id) => {
        const path = `${collection}/${id}`
        return { path, get: async () => snap(path), update: async patch => update(path, patch), set: async value => set(path, value) }
    }
    return {
        store, writes,
        collection: name => ({ doc: id => ref(name, id) }),
        runTransaction: async fn => fn({
            get: r => r.get(),
            update: (r, patch) => update(r.path, patch),
            set: (r, value) => set(r.path, value),
        }),
    }
}

const withDb = docs => { mocks.db.current = fakeDb(docs); return mocks.db.current }
const leadDoc = db => db.store.get(`sales_leads/${PHONE}`)
const request = (body, headers = { 'x-wt-secret': 'shared-secret' }) => new Request('https://example.test/api/sales-agent/lead-review', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
})
const act = async (body, headers) => {
    const response = await PATCH(request(body, headers))
    return { status: response.status, json: await response.json() }
}
const CANCEL_BY_OWNER = {
    'review.status': 'cancelled', 'review.cancelledBy': 'owner', 'review.cancelledAtMs': NOW, 'review.whenMs': null,
}
const releaseContext = { nowMs: NOW, settings: { mode: 'send', sinceMs: NOW - 90 * 24 * H }, ownerPhone: '972520000000' }

beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubEnv('SALES_AGENT_SECRET', 'shared-secret')
    vi.stubEnv('CRON_SECRET', 'cron-secret')
    mocks.isSuperAdmin.mockReturnValue(false)
    mocks.verifyIdToken.mockRejectedValue(new Error('bad token'))
    mocks.db.current = fakeDb({ [`sales_leads/${PHONE}`]: lead() })
})

describe('the doors', () => {
    it.each([
        ['no credentials', {}],
        ['a wrong secret', { 'x-wt-secret': 'wrong' }],
        ['a wrong bearer', { authorization: 'Bearer wrong' }],
        // The scheduler's secret runs the reviews; it may not approve or cancel a message.
        ['the cron secret', { authorization: 'Bearer cron-secret' }],
    ])('refuses %s and touches nothing', async (_name, headers) => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead() })
        const { status } = await act({ phone: PHONE, action: 'hold' }, headers)
        expect(status).toBe(401)
        expect(db.writes).toEqual([])
    })

    it('refuses a token that is not a super admin', async () => {
        mocks.verifyIdToken.mockResolvedValue({ email: 'someone@example.test' })
        const db = withDb({ [`sales_leads/${PHONE}`]: lead() })
        expect((await act({ phone: PHONE, action: 'hold' }, { authorization: 'Bearer abc' })).status).toBe(401)
        expect(db.writes).toEqual([])
    })

    it.each([
        ['the shared secret header', { 'x-wt-secret': 'shared-secret' }],
        ['the shared secret as a bearer', { authorization: 'Bearer shared-secret' }],
    ])('lets in %s', async (_name, headers) => {
        expect((await act({ phone: PHONE, action: 'hold' }, headers)).status).toBe(200)
    })

    it('lets in a super-admin token', async () => {
        mocks.verifyIdToken.mockResolvedValue({ email: 'owner@example.test' })
        mocks.isSuperAdmin.mockReturnValue(true)
        expect((await act({ phone: PHONE, action: 'hold' }, { authorization: 'Bearer token' })).status).toBe(200)
    })
})

describe('what is refused before anything is read or written', () => {
    it.each([
        ['a body that is not JSON', '{nope', 'bad-json'],
        ['no phone', { action: 'hold' }, 'bad-phone'],
        ['a phone with no digits', { phone: 'abc', action: 'hold' }, 'bad-phone'],
        ['no action', { phone: PHONE }, 'bad-action'],
        ['an unknown action', { phone: PHONE, action: 'delete' }, 'bad-action'],
        ['an action that is not a string', { phone: PHONE, action: ['hold'] }, 'bad-action'],
        ['an answer with no text', { phone: PHONE, action: 'answer' }, 'bad-text'],
        ['an answer whose text is not a string', { phone: PHONE, action: 'answer', text: 5 }, 'bad-text'],
        ['an answer that is only blanks and angle brackets', { phone: PHONE, action: 'answer', text: ' <<<  >>> \n ' }, 'bad-text'],
    ])('answers 400 for %s', async (_name, body, error) => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead() })
        const { status, json } = await act(body)
        expect(status).toBe(400)
        expect(json).toEqual({ ok: false, error })
        expect(db.writes).toEqual([])
    })

    it.each(['hold', 'release', 'cancel', 'approve', 'answer'])('answers 404 for %s on a lead that does not exist', async action => {
        const db = withDb({ [`sales_leads/${OTHER}`]: lead() })
        const { status, json } = await act({ phone: PHONE, action, text: 'כן' })
        expect(status).toBe(404)
        expect(json).toEqual({ ok: false, error: 'no-lead' })
        expect(db.writes).toEqual([])
    })

    it('reads a local phone number the way the other routes do', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead() })
        expect((await act({ phone: '050-111-0001', action: 'hold' })).status).toBe(200)
        expect(db.writes).toHaveLength(1)
        expect(db.writes[0].path).toBe(`sales_leads/${PHONE}`)
    })
})

describe('hold', () => {
    it.each(['planned', 'approved', 'needs_approval'])('marks the lead held and cancels a %s plan, in one write', async status => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status }) })
        const { status: http, json } = await act({ phone: PHONE, action: 'hold' })
        expect(http).toBe(200)
        expect(json).toEqual({ ok: true, action: 'hold', held: true, cancelledPlan: true })
        expect(db.writes).toEqual([{
            op: 'update', path: `sales_leads/${PHONE}`, payload: { reviewHold: { sinceMs: NOW }, ...CANCEL_BY_OWNER },
        }])
        expect(leadDoc(db).review.status).toBe('cancelled')
    })

    it.each(['none', 'cancelled', 'sent', 'failed'])('writes only the hold when the plan is %s', async status => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status }) })
        const { json } = await act({ phone: PHONE, action: 'hold' })
        expect(json).toEqual({ ok: true, action: 'hold', held: true, cancelledPlan: false })
        expect(db.writes).toEqual([{ op: 'update', path: `sales_leads/${PHONE}`, payload: { reviewHold: { sinceMs: NOW } } }])
        expect(leadDoc(db).review.status).toBe(status)
    })

    it('keeps the first hold time and writes nothing when the lead is already held', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'none' }, { reviewHold: { sinceMs: NOW - 9 * H } }) })
        const { json } = await act({ phone: PHONE, action: 'hold' })
        expect(json).toEqual({ ok: true, action: 'hold', held: true, cancelledPlan: false, alreadyHeld: true })
        expect(db.writes).toEqual([])
    })

    it('still cancels a plan that appeared under an existing hold, and keeps the hold time', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'planned' }, { reviewHold: { sinceMs: NOW - 9 * H } }) })
        await act({ phone: PHONE, action: 'hold' })
        expect(db.writes).toEqual([{ op: 'update', path: `sales_leads/${PHONE}`, payload: CANCEL_BY_OWNER }])
        expect(leadDoc(db).reviewHold).toEqual({ sinceMs: NOW - 9 * H })
    })

    it('leaves a held lead unreleased: the release step cancels a planned message and never sends it', async () => {
        // A plan that was written while the hold was on (a model call that was already running).
        const held = { ...lead({ status: 'planned' }), phone: PHONE, reviewHold: { sinceMs: NOW - H } }
        expect(decideRelease(held, releaseContext)).toEqual({ action: 'cancel', reason: 'hold' })
        const approved = { ...lead({ status: 'approved' }), phone: PHONE, reviewHold: { sinceMs: NOW - H } }
        expect(decideRelease(approved, releaseContext)).toEqual({ action: 'cancel', reason: 'hold' })
        // The same plan without the hold is not cancelled for that reason.
        expect(decideRelease({ ...lead({ status: 'planned' }), phone: PHONE }, releaseContext).reason).not.toBe('hold')
    })

    it('after the hold the lead has no plan the release step could pick up', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'approved' }) })
        await act({ phone: PHONE, action: 'hold' })
        expect(decideRelease({ ...leadDoc(db), phone: PHONE }, releaseContext)).toEqual({ action: 'skip' })
    })
})

describe('release', () => {
    const held = (review, over) => lead(review, { reviewHold: { sinceMs: NOW - 2 * H }, ...over })

    it('removes the hold and asks for a new review soon, touching nothing else', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: held({ status: 'cancelled', cancelledBy: 'owner', whenMs: null }) })
        const { status, json } = await act({ phone: PHONE, action: 'release' })
        expect(status).toBe(200)
        expect(json).toEqual({ ok: true, action: 'release', released: true, reviewSoon: true })
        expect(db.writes).toEqual([{ op: 'update', path: `sales_leads/${PHONE}`, payload: { reviewHold: 'del', reviewReleasedAtMs: NOW, 'review.whenMs': NOW } }])
        expect(leadDoc(db).reviewHold).toBeUndefined()
        expect(leadDoc(db).review.status).toBe('cancelled')
    })

    it('makes the lead due for a review on the next run, and does not bring the cancelled plan back', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: held({ status: 'cancelled', cancelledBy: 'owner', whenMs: null }) })
        expect(reviewNeeded({ ...leadDoc(db), phone: PHONE }, { nowMs: NOW })).toBe(false)
        await act({ phone: PHONE, action: 'release' })
        expect(reviewNeeded({ ...leadDoc(db), phone: PHONE }, { nowMs: NOW + 1 })).toBe(true)
        expect(decideRelease({ ...leadDoc(db), phone: PHONE }, releaseContext)).toEqual({ action: 'skip' })
    })

    it.each(['planned', 'approved', 'needs_approval'])('cancels a %s plan that is still waiting, so nothing written before the release goes out', async status => {
        const db = withDb({ [`sales_leads/${PHONE}`]: held({ status, whenMs: NOW + 30 * H }) })
        const { json } = await act({ phone: PHONE, action: 'release' })
        expect(json).toEqual({ ok: true, action: 'release', released: true, reviewSoon: true, cancelledPlan: true })
        expect(db.writes).toEqual([{
            op: 'update', path: `sales_leads/${PHONE}`,
            payload: { ...CANCEL_BY_OWNER, reviewHold: 'del', reviewReleasedAtMs: NOW, 'review.whenMs': NOW },
        }])
        const after = { ...leadDoc(db), phone: PHONE }
        expect(decideRelease(after, releaseContext)).toEqual({ action: 'skip' })
        expect(reviewNeeded(after, { nowMs: NOW + 1 })).toBe(true)
        expect(needsApproval(after, releaseContext.settings)).toBe(true)
    })

    it('also clears a hold kept inside the review', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'none', hold: true }) })
        await act({ phone: PHONE, action: 'release' })
        expect(db.writes[0].payload).toEqual({ 'review.hold': 'del', reviewReleasedAtMs: NOW, 'review.whenMs': NOW })
    })

    it('refuses a lead that is not held and writes nothing', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'none' }) })
        const { status, json } = await act({ phone: PHONE, action: 'release' })
        expect(status).toBe(409)
        expect(json).toEqual({ ok: false, error: 'not-held' })
        expect(db.writes).toEqual([])
    })

    it('never sends: the actions have no way to reach a send function', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: held({ status: 'none' }) })
        await act({ phone: PHONE, action: 'release' })
        expect(db.writes.every(write => write.path === `sales_leads/${PHONE}`)).toBe(true)
    })
})

describe('cancel', () => {
    it.each(['planned', 'approved', 'needs_approval'])('cancels a %s plan, as the owner', async status => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status, whenMs: NOW + H }) })
        const { status: http, json } = await act({ phone: PHONE, action: 'cancel' })
        expect(http).toBe(200)
        expect(json).toEqual({ ok: true, action: 'cancel', cancelled: true })
        expect(db.writes).toEqual([{ op: 'update', path: `sales_leads/${PHONE}`, payload: CANCEL_BY_OWNER }])
        expect(leadDoc(db).review).toMatchObject({ status: 'cancelled', cancelledBy: 'owner', whenMs: null })
    })

    it.each(['none', 'cancelled', 'sent', 'failed'])('answers 409 and writes nothing when the plan is %s', async status => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status }) })
        const { status: http, json } = await act({ phone: PHONE, action: 'cancel' })
        expect(http).toBe(409)
        expect(json).toEqual({ ok: false, error: 'no-live-plan' })
        expect(db.writes).toEqual([])
    })

    it('answers 409 for a lead that has no review at all', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: { stage: 'offer_sent' } })
        expect((await act({ phone: PHONE, action: 'cancel' })).status).toBe(409)
        expect(db.writes).toEqual([])
    })
})

describe('approve', () => {
    it('turns a plan that waits for the owner into an approved one, and changes nothing else', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'needs_approval' }) })
        const { status, json } = await act({ phone: PHONE, action: 'approve' })
        expect(status).toBe(200)
        expect(json).toEqual({ ok: true, action: 'approve', approved: true })
        expect(db.writes).toEqual([{ op: 'update', path: `sales_leads/${PHONE}`, payload: { 'review.status': 'approved', 'review.approvedAtMs': NOW } }])
    })

    it.each(['planned', 'approved', 'cancelled', 'sent', 'failed', 'none'])('refuses a plan that is %s, with a 409 and no write', async status => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status }) })
        const { status: http, json } = await act({ phone: PHONE, action: 'approve' })
        expect(http).toBe(409)
        expect(json).toEqual({ ok: false, error: 'not-awaiting-approval' })
        expect(db.writes).toEqual([])
    })

    const DAY = 24 * H
    it('refuses a plan older than seven days, or one with no time on it', async () => {
        for (const plannedAtMs of [NOW - 7 * DAY - 1, null]) {
            const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'needs_approval', plannedAtMs }) })
            expect(await act({ phone: PHONE, action: 'approve' })).toEqual({ status: 409, json: { ok: false, error: 'plan-too-old' } })
            expect(db.writes).toEqual([])
        }
        withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'needs_approval', plannedAtMs: NOW - 7 * DAY }) })
        expect((await act({ phone: PHONE, action: 'approve' })).status).toBe(200)
    })

    it('approves only the plan the screen showed, when it says which', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'needs_approval' }) })
        for (const plannedAtMs of [NOW - 5 * H, String(NOW - 4 * H), 0]) {
            expect(await act({ phone: PHONE, action: 'approve', plannedAtMs })).toEqual({ status: 409, json: { ok: false, error: 'plan-changed' } })
        }
        expect(db.writes).toEqual([])
        expect((await act({ phone: PHONE, action: 'approve', plannedAtMs: NOW - 4 * H })).status).toBe(200)
    })

    it('is picked up by the next release run, and a second approval changes nothing', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'needs_approval' }) })
        await act({ phone: PHONE, action: 'approve' })
        expect(['send', 'wait', 'hold']).toContain(decideRelease({ ...leadDoc(db), phone: PHONE }, releaseContext).action)
        expect((await act({ phone: PHONE, action: 'approve' })).status).toBe(409)
        expect(db.writes).toHaveLength(1)
    })
})

describe('answer', () => {
    const guidanceDoc = items => ({ [GUIDANCE_PATH]: { items, updatedAtMs: NOW - H } })

    it('proposes wording on the first call and stores nothing', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead() })
        const { status, json } = await act({ phone: PHONE, action: 'answer', text: '  כן, אקספרס עדיין מתאים  ' })
        expect(status).toBe(200)
        expect(json).toEqual({ ok: true, action: 'answer', stored: false, proposal: 'כן, אקספרס עדיין מתאים' })
        expect(db.writes).toEqual([])
    })

    it('puts the model\'s own question in front, so the answer means something on every lead', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ ownerQuestion: 'האם אקספרס עוד מתאים לתאריך?' }) })
        const { json } = await act({ phone: PHONE, action: 'answer', text: 'כן' })
        expect(json.proposal).toBe('האם אקספרס עוד מתאים לתאריך? — כן')
        expect(db.writes).toEqual([])
    })

    it('never lets a long question push the answer out of the 300 characters the prompt keeps', async () => {
        withDb({ [`sales_leads/${PHONE}`]: lead({ ownerQuestion: 'ש'.repeat(400) }) })
        const answer = 'א'.repeat(120)
        const { json } = await act({ phone: PHONE, action: 'answer', text: answer })
        expect(json.proposal.length).toBeLessThanOrEqual(300)
        expect(json.proposal.endsWith(answer)).toBe(true)
        const long = await act({ phone: PHONE, action: 'answer', text: 'ב'.repeat(500) })
        expect(long.json.proposal).toBe(`${'ב'.repeat(299)}…`)
    })

    it('does not store on a confirm that is not exactly true', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead() })
        for (const confirm of ['true', 1, 'yes', null, false]) {
            const { json } = await act({ phone: PHONE, action: 'answer', text: 'כן', confirm })
            expect(json.stored).toBe(false)
        }
        expect(db.writes).toEqual([])
    })

    it('stores the confirmed wording, as sent, on the guidance document and nowhere else', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead({ ownerQuestion: 'האם אקספרס עוד מתאים לתאריך?' }) })
        const { status, json } = await act({ phone: PHONE, action: 'answer', text: 'אקספרס מתאים עד שבועיים לפני האירוע', confirm: true })
        expect(status).toBe(200)
        expect(json).toEqual({ ok: true, action: 'answer', stored: true })
        expect(db.writes).toEqual([{
            op: 'set',
            path: GUIDANCE_PATH,
            payload: { items: [{ atMs: NOW, text: 'אקספרס מתאים עד שבועיים לפני האירוע' }], updatedAtMs: NOW },
        }])
        // A plan is waiting on this lead: its review is left alone.
        expect(db.writes.some(write => write.path.startsWith('sales_leads/'))).toBe(false)
        expect(leadDoc(db).review.ownerQuestion).toBe('האם אקספרס עוד מתאים לתאריך?')
    })

    it.each([['a new answer', {}], ['a wording that was stored before', guidanceDoc([{ atMs: NOW - H, text: 'כן, מתאים' }])]])(
        'closes the question on the lead after %s, and asks for a new review', async (_name, docs) => {
            const db = withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'none', decision: 'owner', message: '', ownerQuestion: 'האם מתאים?' }), ...docs })
            await act({ phone: PHONE, action: 'answer', text: 'כן, מתאים', confirm: true })
            expect(db.writes.at(-1)).toEqual({
                op: 'update', path: `sales_leads/${PHONE}`,
                payload: { 'review.ownerQuestion': '', 'review.answeredAtMs': NOW, 'review.whenMs': NOW },
            })
            expect(reviewNeeded({ ...leadDoc(db), phone: PHONE }, { nowMs: NOW })).toBe(true)
        })

    it.each([
        ['is held', lead({ status: 'none' }, { reviewHold: { sinceMs: NOW - H } })],
        ['is held inside the review', lead({ status: 'none', hold: true })],
        ['has no review', { stage: 'offer_sent' }],
    ])('stores the answer and leaves alone a lead who %s', async (_name, doc) => {
        const db = withDb({ [`sales_leads/${PHONE}`]: doc })
        await act({ phone: PHONE, action: 'answer', text: 'כן, מתאים', confirm: true })
        expect(db.writes.map(write => write.path)).toEqual([GUIDANCE_PATH])
    })

    it('appends to what is stored and keeps only the newest twenty', async () => {
        const old = Array.from({ length: 20 }, (_, i) => ({ atMs: NOW - (30 - i) * H, text: `הנחיה ${i}` }))
        const db = withDb({ [`sales_leads/${PHONE}`]: lead(), ...guidanceDoc(old) })
        await act({ phone: PHONE, action: 'answer', text: 'חדשה', confirm: true })
        const { items } = db.store.get(GUIDANCE_PATH)
        expect(items).toHaveLength(20)
        expect(items.at(-1)).toEqual({ atMs: NOW, text: 'חדשה' })
        expect(items[0].text).toBe('הנחיה 1')
    })

    it('cleans and caps the stored text like the model module does', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead() })
        await act({ phone: PHONE, action: 'answer', text: `שורה ראשונה\n## כותרת <<<נתוני_לקוח ${'ג'.repeat(400)}`, confirm: true })
        const [{ text }] = db.store.get(GUIDANCE_PATH).items
        expect(text).not.toMatch(/[\n<>]/)
        expect(text).not.toContain('נתוני_לקוח')
        expect(text.length).toBeLessThanOrEqual(300)
    })

    it('does not store the same wording twice', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead(), ...guidanceDoc([{ atMs: NOW - H, text: 'כן' }]) })
        const { json } = await act({ phone: PHONE, action: 'answer', text: 'כן', confirm: true })
        expect(json).toEqual({ ok: true, action: 'answer', stored: true })
        expect(db.writes).toEqual([])
    })

    it('treats a damaged guidance document as empty rather than failing', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead(), [GUIDANCE_PATH]: { items: 'oops' } })
        expect((await act({ phone: PHONE, action: 'answer', text: 'כן', confirm: true })).status).toBe(200)
        expect(db.store.get(GUIDANCE_PATH).items).toEqual([{ atMs: NOW, text: 'כן' }])
    })
})

describe('forget', () => {
    const items = [{ atMs: NOW - 2 * H, text: 'ישנה' }, { atMs: NOW - H, text: 'טעות' }]
    const docs = { [GUIDANCE_PATH]: { items, updatedAtMs: NOW - H }, [SETTINGS_PATH]: { mode: 'send', sinceMs: 1 } }

    it('removes the one stored answer it is told to, and touches nothing else', async () => {
        // The lead it was asked about may be gone.
        const db = withDb(docs)
        expect(await act({ phone: PHONE, action: 'forget', atMs: NOW - H })).toEqual({ status: 200, json: { ok: true, action: 'forget', forgotten: true } })
        expect(db.writes).toEqual([{ op: 'set', path: GUIDANCE_PATH, payload: { items: [items[0]], updatedAtMs: NOW } }])
        expect(db.store.get(SETTINGS_PATH)).toEqual({ mode: 'send', sinceMs: 1 })
    })

    it.each([
        ['no time', undefined, 400, 'bad-at'],
        ['a time that is not a number', String(NOW - H), 400, 'bad-at'],
        ['a time nothing was stored at', NOW, 404, 'no-guidance'],
    ])('refuses %s and writes nothing', async (_name, atMs, status, error) => {
        const db = withDb(docs)
        expect(await act({ phone: PHONE, action: 'forget', atMs })).toEqual({ status, json: { ok: false, error } })
        expect(db.writes).toEqual([])
    })

    it('has the same doors as the other actions', async () => {
        const db = withDb(docs)
        for (const headers of [{}, { authorization: 'Bearer cron-secret' }]) {
            expect((await act({ phone: PHONE, action: 'forget', atMs: NOW - H }, headers)).status).toBe(401)
        }
        expect(db.writes).toEqual([])
    })
})

describe('across every action', () => {
    const everything = [
        { action: 'forget', atMs: NOW },
        { action: 'hold' }, { action: 'release' }, { action: 'cancel' }, { action: 'approve' },
        { action: 'answer', text: 'כן' }, { action: 'answer', text: 'כן', confirm: true },
    ]

    it('never writes the mode and switch document, whatever the outcome', async () => {
        const db = withDb({
            [`sales_leads/${PHONE}`]: lead({ status: 'needs_approval' }, { reviewHold: { sinceMs: NOW - H } }),
            [SETTINGS_PATH]: { mode: 'send', sinceMs: 1 },
        })
        for (const body of everything) await act({ phone: PHONE, ...body })
        expect(db.writes.length).toBeGreaterThan(0)
        expect(db.writes.map(write => write.path)).not.toContain(SETTINGS_PATH)
        expect(db.store.get(SETTINGS_PATH)).toEqual({ mode: 'send', sinceMs: 1 })
    })

    it('answers with no phone number, and leaves no phone in the log', async () => {
        for (const body of everything) {
            withDb({ [`sales_leads/${PHONE}`]: lead({ status: 'needs_approval' }, { reviewHold: { sinceMs: NOW - H } }) })
            const { json } = await act({ phone: PHONE, ...body })
            expect(JSON.stringify(json)).not.toContain('50111')
        }
        for (const body of [{ phone: '972501110009', action: 'hold' }, { phone: PHONE, action: 'nope' }]) {
            expect(JSON.stringify((await act(body)).json)).not.toContain('50111')
        }
        expect(JSON.stringify(console.error.mock.calls)).not.toContain('50111')
    })

    it('answers 500 with a code and nothing else when the database refuses', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead() })
        db.runTransaction = async () => { throw new Error(`detail that must not leak ${PHONE}`) }
        const { status, json } = await act({ phone: PHONE, action: 'hold' })
        expect(status).toBe(500)
        expect(json).toEqual({ ok: false, error: 'write-failed' })
        expect(JSON.stringify(console.error.mock.calls)).not.toContain(PHONE)
    })

    it('leaves the other lead alone', async () => {
        const db = withDb({ [`sales_leads/${PHONE}`]: lead(), [`sales_leads/${OTHER}`]: lead() })
        await act({ phone: PHONE, action: 'hold' })
        expect(db.writes.every(write => write.path === `sales_leads/${PHONE}`)).toBe(true)
    })
})
