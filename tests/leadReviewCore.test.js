// The rules for smart lead reviews: who may be reviewed, when a review is due,
// and whether the next message may go out now. Pure rules, invented data only.
import { describe, expect, it } from 'vitest'
import {
    REVIEW_LIMITS,
    isHardOptOut,
    isOpenBook,
    isOptOut,
    needsApproval,
    planIsTooOld,
    reviewBlock,
    reviewNeeded,
    sendDecision,
    splitBookPhones,
} from '@/lib/salesAgent/leadReviewCore'

const H = 3600 * 1000
const DAY = 24 * H
// A Tuesday late morning in Israel: inside send hours, no holiday.
const now = Date.parse('2026-12-15T11:00:00+02:00')
const stamp = ms => ({ toMillis: () => ms })
const OWNER = '972500000222'

const lead = (over = {}) => ({
    phone: '972500000111',
    stage: 'engaged',
    createdAt: stamp(now - 3 * DAY),
    lastInboundAt: stamp(now - 5 * H),
    turns: [
        { role: 'user', text: 'שלום, מתעניין בספר' },
        { role: 'assistant', text: 'שמחים לעזור' },
    ],
    ...over,
})
const said = text => ({ turns: [{ role: 'user', text }, { role: 'assistant', text: 'תשובה' }] })
const block = (over, options = {}) => reviewBlock(lead(over), { nowMs: now, ownerPhone: OWNER, ...options })

describe('REVIEW_LIMITS', () => {
    it('holds the limits in one place', () => {
        expect(REVIEW_LIMITS).toEqual({
            maxInRow: 3,
            minGapMs: 2 * DAY,
            perRun: 10,
            activeDays: 30,
            reviewIdleMs: 3 * H,
            reviewsPerRun: 6,
        })
    })
})

describe('isOptOut', () => {
    it.each([
        'לא רלוונטי, תודה',
        'תפסיקו לכתוב לי',
        'הסר',
        '"הסר"',
        'הסירו אותי מהרשימה',
        'אני לא מעוניין',
        'לא מעוניינת, תודה',
        'אל תשלחו לי הודעות',
        'לא תודה',
        'לא תודה.',
        'לא תודה רבה',
        'stop',
        'STOP',
        'Stop!',
        'unsubscribe',
        'Unsubscribe.',
        'remove me',
        'no',
        'No.',
        'no thanks',
        'No thank you',
        'לא',
        'לא.',
        'עזבו אותי',
        'עזוב אותי',
        'די',
        'מספיק',
        'stop messaging me',
        'Please stop messaging me.',
        'stop texting me',
        'stop sending',
        'unsubscribe me',
        'remove me from the list',
        "don't contact me",
        'Do not message me',
        'stop it',
        'please stop',
        'תעזבו אותי',
        'עזבו אותי בשקט',
        'די כבר',
        'מספיק כבר',
        'לא רוצה',
        'לא מתאים לי',
        'תודה אבל לא מעוניין',
        'תודה, אבל אני לא מעוניינת',
        'אנא הסירו אותי',
        'אל תפנו אלי',
    ])('is true for %s', text => {
        expect(isOptOut(text)).toBe(true)
    })

    it.each([
        'לא יודע, צריך לחשוב',
        'אני לא בטוח עדיין',
        'אחזור אליך אחרי החג',
        'לא כרגע',
        'כמה זה עולה?',
        'אפשר להסיר את הכריכה?',
        'לא עכשיו תודה',
        'לא רלוונטי כרגע, נחזור בעוד חודש',
        'אני לא מעוניין בסטנדים',
        'ויתרנו על הסטנדים',
        'לא מעוניין בינתיים',
        'stop by tomorrow?',
        'no problem, send it',
        'כן, אבל לא עכשיו',
        'אפשר להסיר אותי מהקבוצה של המשפחה?',
        'לא מתאים לי הצבע, יש עוד?',
        'לא רוצה סטנדים',
        'די כבר עם הסטנדים, מה עם הכריכה?',
        'stop sending it until Sunday',
        'please do not contact me before the weekend',
        '',
        null,
    ])('is false for %s', text => {
        expect(isOptOut(text)).toBe(false)
    })

    it('does not treat a long message that merely contains the words as a refusal', () => {
        const long = 'שלום רב, הבת שלי חוגגת בת מצווה בעוד חודשיים ויש לי כמה שאלות על הספר, '
            + 'אבל בקשר לסטנדרים של השולחנות אני לא מעוניין בינתיים ורוצה לשמוע עוד על האפשרויות'
        expect(isOptOut(long)).toBe(false)
    })
})

describe('reviewBlock', () => {
    it('is null for a quiet new lead', () => {
        expect(block()).toBeNull()
    })

    it('is null for a lead who opened a free book and did not pay', () => {
        // Opening a free book writes nothing to the lead's weddingId or customerSource: those are
        // set only for a payment, an order backfill or a customer the owner added by hand.
        expect(block({
            turns: [
                { role: 'user', text: 'פתחתי את הספר, נראה יפה' },
                { role: 'assistant', text: 'מעולה, אפשר להמשיך' },
            ],
            stage: 'engaged',
            paymentVerified: false,
        })).toBeNull()
    })

    it('still blocks a lead who has a book and has paid', () => {
        expect(block({ weddingId: 'book-1', paymentVerified: true })).toBe('paid')
    })

    it.each([
        ['the owner', { phone: OWNER }, 'owner'],
        ['a test phone', { phone: '972500000912' }, 'owner'],
        ['paid', { paymentVerified: true }, 'paid'],
        ['has a book of their own', { weddingId: 'book-1' }, 'customer'],
        ['came from the customer records', { customerSource: 'order-backfill' }, 'customer'],
        ['bought', { stage: 'closed_won' }, 'closed'],
        ['said no for good', { stage: 'closed_lost' }, 'closed'],
        ['has an event that is over', { eventDate: '2026-12-10' }, 'event-past'],
        ['was marked as opted out', { review: { optedOut: true } }, 'opted-out'],
        ['refused once and wrote "thanks" later', { reviewOptedOutAtMs: now - DAY, ...said('תודה רבה') }, 'opted-out'],
        ['asked to be removed', said('הסר'), 'opted-out'],
        ['wrote only "stop"', said('STOP'), 'opted-out'],
        ['wrote only "unsubscribe"', said('unsubscribe'), 'opted-out'],
        ['wrote only "no"', said('no'), 'opted-out'],
        ['wrote only "לא"', said('לא'), 'opted-out'],
        ['said "leave me alone"', said('עזבו אותי'), 'opted-out'],
        ['said "enough"', said('מספיק'), 'opted-out'],
        ['said "די"', said('די'), 'opted-out'],
        ['said no thanks', said('לא תודה'), 'opted-out'],
        ['has been silent for over thirty days', { lastInboundAt: stamp(now - 31 * DAY) }, 'inactive'],
        ['never wrote', { lastInboundAt: undefined }, 'inactive'],
    ])('is %s -> %s', (_name, over, code) => {
        expect(block(over)).toBe(code)
    })

    it.each([
        'לא יודע, צריך לחשוב',
        'לא כרגע',
        'לא עכשיו תודה',
        'אפשר להסיר את הכריכה?',
        // A pause that names a return date, and declining one add-on, are not refusals.
        'לא רלוונטי כרגע, נחזור בעוד חודש',
        'ויתרנו על הסטנדים',
        'אני לא מעוניין בסטנדים',
    ])('does not block a lead who wrote %s', text => {
        expect(block(said(text))).toBeNull()
    })

    it('does not block a long message that contains "not interested for now"', () => {
        const long = 'שלום רב, הבת שלי חוגגת בת מצווה בעוד חודשיים ויש לי כמה שאלות על הספר, '
            + 'אבל בקשר לסטנדים של השולחנות אני לא מעוניין בינתיים ורוצה לשמוע עוד על האפשרויות'
        expect(block(said(long))).toBeNull()
    })

    it('matches the owner phone however it is written', () => {
        expect(block({ phone: '972500000222' }, { ownerPhone: '+972500000222' })).toBe('owner')
        expect(block({ phone: '972500000222' }, { ownerPhone: '0500000222' })).toBe('owner')
        expect(block({ phone: '972500000111' }, { ownerPhone: '+972500000222' })).toBeNull()
    })

    it('puts paid before customer, and customer before closed', () => {
        expect(block({ paymentVerified: true, weddingId: 'book-1', stage: 'closed_won' })).toBe('paid')
        expect(block({ weddingId: 'book-1', stage: 'closed_won' })).toBe('customer')
    })

    it('reads the last thing the lead wrote, not an earlier line', () => {
        expect(block({
            turns: [
                { role: 'user', text: 'הסר' },
                { role: 'assistant', text: 'בסדר' },
                { role: 'user', text: 'חשבתי שוב, כמה זה עולה?' },
                { role: 'assistant', text: 'כך וכך' },
            ],
        })).toBeNull()
    })

    it('keeps a silent lead active while their event is still ahead', () => {
        expect(block({ lastInboundAt: stamp(now - 40 * DAY), eventDate: '2027-02-01' })).toBeNull()
    })

    it('counts an event today as still ahead', () => {
        expect(block({ eventDate: '2026-12-15' })).toBeNull()
    })

    it('ignores an event date it cannot read', () => {
        expect(block({ eventDate: 'בקרוב' })).toBeNull()
    })

    it('reads the day in Israel, not in UTC', () => {
        // 23:30 UTC on 14 Dec is 01:30 on 15 Dec in Israel: an event on the 14th is over.
        const lateUtc = Date.parse('2026-12-14T23:30:00Z')
        expect(reviewBlock(lead({ eventDate: '2026-12-14', lastInboundAt: stamp(lateUtc - H) }), { nowMs: lateUtc })).toBe('event-past')
    })

    it('reads the time stored as a plain number or as seconds', () => {
        expect(block({ lastInboundAt: now - 40 * DAY })).toBe('inactive')
        expect(block({ lastInboundAt: { _seconds: (now - 40 * DAY) / 1000 } })).toBe('inactive')
    })
})

// Asked us to stop: kept for good. Anything that could be the answer to a question of ours is not.
const HARD = [
    'stop', 'please stop', 'stop it', 'unsubscribe', 'unsubscribe me', 'remove me', 'remove me from the list',
    'stop messaging me', 'stop texting me', 'stop sending', "don't contact me", 'do not message me',
    'תפסיקו', 'תפסיקו לכתוב לי', 'הפסיקו לשלוח לי הודעות', 'הסר', 'הסירו אותי', 'תסירו אותי מהרשימה', 'אנא הסירו אותי',
    'עזבו אותי', 'תעזבו אותי בשקט', 'אל תשלחו לי הודעות', 'אל תפנו אלי', 'אל תכתבו לי',
    'לא מעוניין', 'לא מעוניינת, תודה', 'אני לא מעוניין', 'תודה אבל לא מעוניין', 'לא רלוונטי', 'לא רלוונטי, תודה',
]
const SOFT = ['לא', 'no', 'די', 'די כבר', 'מספיק', 'לא תודה', 'לא תודה רבה', 'no thanks', 'no thank you', 'לא רוצה', 'לא מתאים לי']

// What people write back to our own last line, "if this is no longer relevant, write to me and I will stop".
const ECHOES = [
    'כבר לא רלוונטי', 'זה כבר לא רלוונטי', 'זה לא רלוונטי', 'לא רלוונטי לי', 'אנחנו כבר לא מעוניינים',
    'הסר אותי בבקשה מהרשימה', 'תורידו אותי מהרשימה', 'נא להפסיק לשלוח הודעות',
    'תפסיקו לשלוח לי הודעות, אני לא מעוניין', 'די תפסיקו', 'היי, לא רלוונטי תודה',
    'שלום, זה כבר לא רלוונטי עבורנו, תודה רבה', 'Hi, please stop', 'להסיר אותי בבקשה', 'אפשר להסיר אותי מהרשימה?',
    'לא תודה, לא רלוונטי', 'לא רלוונטי.\nתודה',
]
// Close to a refusal, and not one: a pause, one item, or a sentence that goes on to something else.
const NOT_REFUSALS = [
    'לא רלוונטי כרגע', 'לא רלוונטי כרגע, נחזור בחודש הבא', 'זה כבר לא רלוונטי כרגע', 'היי, לא מעוניין בסטנדים, תודה',
    'לא מעוניין בינתיים', 'לא רלוונטי, נדבר אחרי החגים', 'לא מעוניין, אבל אולי בהמשך', 'לא רלוונטי עד ינואר',
    'תפסיקו לשלוח לי הודעות עד יום ראשון', 'תורידו את המחיר', 'תורידו', 'אפשר להסיר?', 'אפשר להסיר את הכריכה?',
    'לא מעוניין בסטנדים, כמה עולה הספר?', 'היי, תודה', 'שלום',
]

describe('isHardOptOut', () => {
    it.each(ECHOES)('hears the answer to our own way out: %s', text => {
        expect(isHardOptOut(text)).toBe(true)
        expect(isOptOut(text)).toBe(true)
        expect(block(said(text))).toBe('opted-out')
    })

    it.each(NOT_REFUSALS)('does not take for a refusal of any kind: %s', text => {
        expect(isHardOptOut(text)).toBe(false)
        expect(isOptOut(text)).toBe(false)
    })

    const thenThanks = text => ({ turns: [{ role: 'user', text }, { role: 'assistant', text: 'בסדר' }, { role: 'user', text: 'תודה' }] })

    it.each(HARD)('is a request to stop: %s', text => {
        expect(isHardOptOut(text)).toBe(true)
        // Never wider than the refusal that blocks today.
        expect(isOptOut(text)).toBe(true)
        expect(block(said(text))).toBe('opted-out')
    })

    it.each(SOFT)('is not, and blocks only while it is the last message: %s', text => {
        expect(isHardOptOut(text)).toBe(false)
        expect(isOptOut(text)).toBe(true)
        expect(block(said(text))).toBe('opted-out')
        expect(block(thenThanks(text))).toBeNull()
    })

    it.each(['', null, 'תודה', 'לא רלוונטי כרגע, נחזור בחודש הבא', 'אפשר להסיר את הכריכה?', 'לא מעוניין בסטנדים', 'stop by tomorrow?'])('is not a refusal at all: %s', text => {
        expect(isHardOptOut(text)).toBe(false)
    })
})

describe('reviewNeeded', () => {
    it('is true when our message is last and the lead has been quiet for three hours', () => {
        expect(reviewNeeded(lead({ lastInboundAt: stamp(now - 3 * H) }), { nowMs: now })).toBe(true)
    })

    it('is false inside the three hours', () => {
        expect(reviewNeeded(lead({ lastInboundAt: stamp(now - 2 * H) }), { nowMs: now })).toBe(false)
    })

    it('is false when the lead wrote last and we owe the answer', () => {
        expect(reviewNeeded(lead({
            turns: [{ role: 'assistant', text: 'שמחים לעזור' }, { role: 'user', text: 'כמה זה עולה?' }],
        }), { nowMs: now })).toBe(false)
    })

    it('is false once a review newer than their last message exists', () => {
        const over = { review: { createdAtMs: now - 2 * H } }
        expect(reviewNeeded(lead(over), { nowMs: now })).toBe(false)
    })

    it('is true again when the lead wrote after the last review', () => {
        const over = { review: { createdAtMs: now - 10 * H } }
        expect(reviewNeeded(lead(over), { nowMs: now })).toBe(true)
    })

    it('is true when a date the review set has arrived, whatever else is true', () => {
        const due = { review: { createdAtMs: now - H, whenMs: now - 1000 }, lastInboundAt: stamp(now - H) }
        expect(reviewNeeded(lead(due), { nowMs: now })).toBe(true)
    })

    it('is false while that date is still ahead', () => {
        const ahead = { review: { createdAtMs: now - H, whenMs: now + DAY }, lastInboundAt: stamp(now - H) }
        expect(reviewNeeded(lead(ahead), { nowMs: now })).toBe(false)
    })

    it('is false for a lead with no conversation', () => {
        expect(reviewNeeded({ phone: '972500000111' }, { nowMs: now })).toBe(false)
    })
})

describe('sendDecision', () => {
    const decide = (over, nowMs = now) => sendDecision(lead(over), { nowMs })

    it('sends plain text inside twenty-four hours of the lead\'s last message', () => {
        expect(decide({ lastInboundAt: stamp(now - 5 * H) })).toMatchObject({ kind: 'text' })
    })

    it('keeps the plain-text window just under twenty-four hours and closes it at exactly twenty-four', () => {
        expect(decide({ lastInboundAt: stamp(now - (24 * H - 60 * 1000)) }).kind).toBe('text')
        expect(decide({ lastInboundAt: stamp(now - 24 * H) }).kind).toBe('template')
    })

    it('sends the template after twenty-four hours', () => {
        expect(decide({ lastInboundAt: stamp(now - 30 * H) })).toMatchObject({ kind: 'template' })
    })

    it('sends the template to a lead whose last message time is unknown', () => {
        expect(decide({ lastInboundAt: undefined })).toMatchObject({ kind: 'template' })
    })

    it.each([
        ['Shabbat', '2026-12-19T11:00:00+02:00', 'shabbat'],
        ['Friday afternoon', '2026-12-18T15:00:00+02:00', 'erev-shabbat'],
        ['before nine', '2026-12-15T08:30:00+02:00', 'too-early'],
        ['after nine at night', '2026-12-15T21:30:00+02:00', 'too-late'],
        ['Yom Kippur', '2026-09-21T11:00:00+03:00', 'holiday'],
    ])('waits on %s', (_name, iso, reason) => {
        const at = Date.parse(iso)
        const decision = sendDecision(lead({ lastInboundAt: stamp(at - 5 * H) }), { nowMs: at })
        expect(decision).toEqual({ kind: 'wait', reason })
    })

    it.each([
        ['Sunday 08:59', '2026-12-13T08:59:00+02:00', { kind: 'wait', reason: 'too-early' }],
        ['Sunday 09:00', '2026-12-13T09:00:00+02:00', { kind: 'text', reason: 'in-window' }],
        ['Friday 13:59', '2026-12-18T13:59:00+02:00', { kind: 'text', reason: 'in-window' }],
        ['Friday 14:00', '2026-12-18T14:00:00+02:00', { kind: 'wait', reason: 'erev-shabbat' }],
    ])('at the edge: %s', (_name, iso, expected) => {
        const at = Date.parse(iso)
        expect(sendDecision(lead({ lastInboundAt: stamp(at - 5 * H) }), { nowMs: at })).toEqual(expected)
    })

    it('still sends on a Friday morning', () => {
        const at = Date.parse('2026-12-18T10:00:00+02:00')
        expect(sendDecision(lead({ lastInboundAt: stamp(at - 5 * H) }), { nowMs: at }).kind).toBe('text')
    })

    describe('messages in a row without a reply', () => {
        const base = now - 9 * DAY
        const sends = (...ages) => ages.map(age => ({ atMs: now - age, kind: 'text' }))

        it('waits after three that were not answered', () => {
            const decision = decide({ lastInboundAt: stamp(base), reviewSends: sends(8 * DAY, 6 * DAY, 4 * DAY) })
            expect(decision).toEqual({ kind: 'wait', reason: 'max-in-row' })
        })

        it('still sends after two', () => {
            expect(decide({ lastInboundAt: stamp(base), reviewSends: sends(6 * DAY, 4 * DAY) }).kind).toBe('template')
        })

        it('does not count sends from before the lead last wrote', () => {
            const decision = decide({
                lastInboundAt: stamp(now - 5 * H),
                reviewSends: sends(20 * DAY, 15 * DAY, 10 * DAY),
            })
            expect(decision.kind).toBe('text')
        })

        it('keeps waiting after three even when a date the lead gave is due', () => {
            const decision = decide({
                lastInboundAt: stamp(base),
                reviewSends: sends(8 * DAY, 6 * DAY, 4 * DAY),
                review: { leadDateMs: now - H },
            })
            expect(decision).toEqual({ kind: 'wait', reason: 'max-in-row' })
        })
    })

    describe('the gap between messages', () => {
        const recent = age => ({ lastInboundAt: stamp(now - 5 * H), reviewSends: [{ atMs: now - age, kind: 'text' }] })

        it('waits when the last message was under two days ago', () => {
            expect(decide(recent(DAY))).toEqual({ kind: 'wait', reason: 'too-soon' })
        })

        it('sends when it was exactly two days ago', () => {
            expect(decide(recent(2 * DAY)).kind).toBe('text')
        })

        it('measures from the last entry, not the first', () => {
            const decision = decide({
                lastInboundAt: stamp(now - 5 * H),
                reviewSends: [{ atMs: now - 10 * DAY, kind: 'text' }, { atMs: now - DAY, kind: 'text' }],
            })
            expect(decision).toEqual({ kind: 'wait', reason: 'too-soon' })
        })

        it('sends sooner when the date the lead named has arrived', () => {
            expect(decide({ ...recent(DAY), review: { leadDateMs: now - H } }).kind).toBe('text')
        })

        it('waits while the date the lead named is still ahead', () => {
            expect(decide({ ...recent(DAY), review: { leadDateMs: now + DAY } })).toEqual({ kind: 'wait', reason: 'too-soon' })
        })

        it('uses a date only once: a message sent after it closes the exception', () => {
            const decision = decide({ ...recent(DAY), review: { leadDateMs: now - 3 * DAY } })
            expect(decision).toEqual({ kind: 'wait', reason: 'too-soon' })
        })
    })
})

describe('needsApproval', () => {
    const since = now - 7 * DAY

    it('is true for a lead whose last message is from before the cut-off', () => {
        expect(needsApproval(lead({ lastInboundAt: stamp(now - 10 * DAY) }), { sinceMs: since })).toBe(true)
    })

    it('is false for a lead who wrote after it', () => {
        expect(needsApproval(lead({ lastInboundAt: stamp(now - 2 * DAY) }), { sinceMs: since })).toBe(false)
    })

    it('is false when no cut-off was set', () => {
        expect(needsApproval(lead({ lastInboundAt: stamp(now - 100 * DAY) }), { sinceMs: null })).toBe(false)
        expect(needsApproval(lead({ lastInboundAt: stamp(now - 100 * DAY) }), { sinceMs: undefined })).toBe(false)
        expect(needsApproval(lead({ lastInboundAt: stamp(now - 100 * DAY) }), {})).toBe(false)
    })

    it('is true for a lead whose last message time is unknown', () => {
        expect(needsApproval(lead({ lastInboundAt: undefined }), { sinceMs: since })).toBe(true)
    })
})

describe('reviewBlock: a lead who owns a book by phone only', () => {
    // The free-book funnel: the lead has no weddingId, but its phone is a book owner's phone.
    const books = new Set(['972501110001'])
    it('is a customer, in any phone format', () => {
        expect(block({ phone: '972501110001' }, { bookPhones: books })).toBe('customer-linked')
        expect(block({ phone: '0501110001' }, { bookPhones: books })).toBe('customer-linked')
    })
    it('is not blocked when no book carries the phone, or the list was not given', () => {
        expect(block({ phone: '972501110002' }, { bookPhones: books })).toBeNull()
        expect(block({ phone: '972501110001' })).toBeNull()
    })
    it('keeps the earlier reasons first', () => {
        expect(block({ phone: '972501110001', paymentVerified: true }, { bookPhones: books })).toBe('paid')
        expect(block({ phone: '972501110001', weddingId: 'w1' }, { bookPhones: books })).toBe('customer')
    })
})

describe('reviewBlock: held by the owner, or waiting for a sample of ours', () => {
    it.each([
        ['a hold on the lead', { reviewHold: { sinceMs: now } }],
        ['a hold inside the review', { review: { hold: true } }],
    ])('is on hold with %s', (_name, over) => {
        expect(block(over)).toBe('hold')
    })

    it('keeps the final reasons before the hold', () => {
        const reviewHold = { sinceMs: now }
        expect(block({ reviewHold, stage: 'closed_lost' })).toBe('closed')
        expect(block({ reviewHold, paymentVerified: true })).toBe('paid')
        expect(block({ reviewHold, reviewOptedOutAtMs: now })).toBe('opted-out')
        expect(block({ reviewHold, lastInboundAt: now - 60 * DAY })).toBe('hold')
    })

    it.each(['received', 'pending', undefined])('waits for a sample whose status is %s', status => {
        expect(block({ designSample: { status } })).toBe('sample')
    })

    it.each(['offered', 'sent'])('is not blocked once the sample was %s', status => {
        expect(block({ designSample: { status } })).toBeNull()
    })
})

describe('reviewNeeded: a date from before the lead wrote', () => {
    // They wrote an hour ago and we answered; the review and its date are older.
    const wrote = review => lead({ lastInboundAt: now - H, review: { whenMs: now - 2 * H, createdAtMs: now - 3 * DAY, ...review } })

    it.each(['none', 'cancelled', 'planned', undefined])('does not bring a lead back mid-conversation (%s)', status => {
        expect(reviewNeeded(wrote({ status }), { nowMs: now })).toBe(false)
        expect(reviewNeeded(wrote({ status }), { nowMs: now + 2 * H })).toBe(true)
    })

    it.each([
        ['the owner let the lead go', { reviewReleasedAtMs: now }, {}],
        ['the owner answered', {}, { answeredAtMs: now }],
        ['a plan was cancelled', {}, { cancelledAtMs: now }],
    ])('still counts a date that was set after they wrote, when %s', (_name, over, review) => {
        // The lead wrote last: only the date can bring it back.
        const turns = [{ role: 'assistant', text: 'היי' }, { role: 'user', text: 'ומה הגודל?' }]
        expect(reviewNeeded({ ...wrote({ ...review, whenMs: now }), turns, ...over }, { nowMs: now })).toBe(true)
        expect(reviewNeeded({ ...wrote({ whenMs: now }), turns }, { nowMs: now })).toBe(false)
    })
})

describe('needsApproval after a release', () => {
    const settings = { sinceMs: now - 30 * DAY }
    it('is true until a message went out after it, and never without a start date', () => {
        const released = over => lead({ reviewReleasedAtMs: now - DAY, ...over })
        expect(needsApproval(released(), settings)).toBe(true)
        expect(needsApproval(released({ reviewSends: [{ atMs: now - 2 * DAY, kind: 'text' }] }), settings)).toBe(true)
        expect(needsApproval(released({ reviewSends: [{ atMs: now - H, kind: 'text' }] }), settings)).toBe(false)
        expect(needsApproval(released(), { sinceMs: null })).toBe(false)
    })
})

describe('planIsTooOld: a plan with a date ahead', () => {
    const day = ms => new Date(ms).toISOString().slice(0, 10)
    const approved = (review = {}, over = {}) => ({ ...lead(over), review: { status: 'approved', plannedAtMs: now - 9 * DAY, approvedAtMs: now - 5 * DAY, whenMs: null, ...review } })
    const waits = (review = {}, over = {}) => ({ ...lead(over), review: { status: 'needs_approval', plannedAtMs: now - 9 * DAY, whenMs: null, ...review } })

    it('counts the three days of an approval from the date on the plan when that is later', () => {
        expect(planIsTooOld(approved(), now)).toBe(true)
        expect(planIsTooOld(approved({ whenMs: now + 2 * DAY }), now)).toBe(false)
        expect(planIsTooOld(approved({ whenMs: now - 3 * DAY }), now)).toBe(false)
        expect(planIsTooOld(approved({ whenMs: now - 3 * DAY - 1 }), now)).toBe(true)
        // A date before the yes shortens nothing.
        expect(planIsTooOld(approved({ approvedAtMs: now - DAY, whenMs: now - 8 * DAY }), now)).toBe(false)
    })

    it.each(['callbackPromised', 'customerCallbackAt'])('counts them from the day in %s as well', field => {
        expect(planIsTooOld(approved({}, { [field]: day(now + 10 * DAY) }), now)).toBe(false)
        expect(planIsTooOld(approved({}, { [field]: day(now - 2 * DAY) }), now)).toBe(false)
        expect(planIsTooOld(approved({}, { [field]: day(now - 5 * DAY) }), now)).toBe(true)
    })

    it.each(['אחרי החגים', '2027-13-45', '2027-02-31', '1.2.2027', 20270101, { day: 1 }])('is not kept alive by a day it cannot read (%s)', value => {
        expect(planIsTooOld(approved({}, { callbackPromised: value }), now)).toBe(true)
        expect(planIsTooOld(waits({}, { customerCallbackAt: value }), now)).toBe(true)
    })

    it.each([undefined, null, NaN, '2026-12-14'])('is too old when the time of the yes is %s, whatever the date', approvedAtMs => {
        expect(planIsTooOld(approved({ approvedAtMs, whenMs: now + 2 * DAY }, { callbackPromised: day(now + 2 * DAY) }), now)).toBe(true)
    })

    it.each([NaN, 'מחר', undefined])('reads nothing from a date that is not a time (%s)', whenMs => {
        expect(planIsTooOld(approved({ whenMs }), now)).toBe(true)
        expect(planIsTooOld(approved({ whenMs, approvedAtMs: now - DAY }), now)).toBe(false)
    })

    it('gives a plan that waits for the owner a week from the latest of the same dates', () => {
        expect(planIsTooOld(waits(), now)).toBe(true)
        expect(planIsTooOld(waits({ whenMs: now - 7 * DAY }), now)).toBe(false)
        expect(planIsTooOld(waits({ whenMs: now - 7 * DAY - 1 }), now)).toBe(true)
        expect(planIsTooOld(waits({}, { callbackPromised: day(now + DAY) }), now)).toBe(false)
        expect(planIsTooOld(waits({ plannedAtMs: undefined, whenMs: now + DAY }), now)).toBe(true)
    })
})

describe('isOpenBook: a book somebody opened and did not pay for', () => {
    const TODAY = '2026-12-15'
    // As the start page writes it.
    const free = (over = {}) => ({ ownerPhone: '0501110001', createdVia: 'self_serve', weddingDate: '2027-02-10', ...over })

    it.each([
        ['opened free, with the event ahead', {}],
        ['opened free, with no date', { weddingDate: undefined }],
        ['on the event day itself', { weddingDate: TODAY }],
        ['opened from the app', { createdVia: 'app' }],
        ['with a payment of nothing', { amountPaid: 0 }],
        ['with every mark empty', { amountPaid: null, paymentStage: '', printOrder: null, printOrderedAt: null, shippedAt: null, deliveredAt: null, closedAt: null, isDemo: false, lifecycleOff: false, orderId: null }],
    ])('is open: %s', (_name, over) => {
        expect(isOpenBook(free(over), TODAY)).toBe(true)
    })

    it.each([
        ['a payment', { amountPaid: 690 }],
        ['a payment as text', { amountPaid: '690.00' }],
        ['a payment nobody can read', { amountPaid: '1,090' }],
        ['a deposit', { paymentStage: 'deposit' }],
        ['a payment stage', { paymentStage: 'paid' }],
        ['a print order', { printOrder: { id: 'p' } }],
        ['a print mark', { printOrderedAt: stamp(now) }],
        ['a shipping mark', { shippedAt: stamp(now) }],
        ['a delivery mark', { deliveredAt: '2026-12-01T10:00:00Z' }],
        ['an approved-for-print mark', { printApprovedAt: '2026-12-01T10:00:00Z' }],
        ['a finished mark from the admin', { handledAt: '2026-12-01T10:00:00Z' }],
        ['a demo mark from the admin', { demoMarkedAt: '2026-12-01T10:00:00Z' }],
        ['a closed book', { closedAt: stamp(now) }],
        ['a demo', { isDemo: true }],
        ['a demo by its origin', { createdVia: 'demo' }],
        ['a book the owner silenced', { lifecycleOff: true }],
        ['an event that was yesterday', { weddingDate: '2026-12-14' }],
        ['an event of yesterday as a timestamp', { weddingDate: stamp(Date.parse('2026-12-14T20:00:00Z')) }],
        ['a date nobody can read', { weddingDate: 'אחרי החגים' }],
        // Paid orders whose amount was never copied to the book (the admin list reads it from the raw order).
        // Before 22.11 a shop order was known only by having no origin at all, and a copy of such a book has none.
        ['no origin', { createdVia: undefined }],
        ['an origin nobody knows', { createdVia: 'import' }],
        ['a book a shop order opened', { createdVia: 'order', amountPaid: null }],
        ['an order number', { orderId: '7001' }],
    ])('is a customer: %s', (_name, over) => {
        expect(isOpenBook(free(over), TODAY)).toBe(false)
    })

    it('reads the event day on the Israel calendar', () => {
        // 23:30 UTC on the 14th is already the 15th in Israel.
        expect(isOpenBook(free({ weddingDate: stamp(Date.parse('2026-12-14T23:30:00Z')) }), TODAY)).toBe(true)
    })

    it.each([[null, TODAY], [undefined, TODAY], [free(), undefined], [free(), 'today']])('is not open when something is missing (%#)', (book, today) => {
        expect(isOpenBook(book, today)).toBe(false)
    })

    describe('splitBookPhones', () => {
        const paid = over => free({ amountPaid: 690, ...over })

        it('keeps customers in the set and phones with only open books beside it', () => {
            const phones = splitBookPhones([free(), paid({ ownerPhone: '0501110002' }), free({ ownerPhone: '' }), {}, { ownerPhone: '0501110003' }], TODAY)
            expect([...phones]).toEqual(['972501110002', '972501110003'])
            expect([...phones.open]).toEqual(['972501110001'])
        })

        it.each([[[free(), paid()]], [[paid({ ownerPhone: '+972 50-111-0001' }), free()]]])('is a customer when one of two books is paid, in either order', books => {
            const phones = splitBookPhones(books, TODAY)
            expect(phones.has('972501110001')).toBe(true)
            expect(phones.open.size).toBe(0)
        })

        it('decides what reviewBlock says', () => {
            expect(block({ phone: '972501110001' }, { bookPhones: splitBookPhones([free()], TODAY) })).toBeNull()
            expect(block({ phone: '972501110001' }, { bookPhones: splitBookPhones([paid()], TODAY) })).toBe('customer-linked')
        })
    })
})
