// The one follow-up the owner approved (30.11.2026): a new lead who went quiet
// hears from us once, inside WhatsApp's 24 hours, and never anyone else.
import { describe, expect, it } from 'vitest'
import { isNudgePreviewCommand, nudgeBlock, nudgeMessage } from '@/lib/salesAgent/leadNudgeCore'
import { OWNER_TEST_PHONE } from '@/lib/salesAgent/ownerTestCore'

const H = 3600 * 1000
const now = Date.parse('2026-12-01T09:30:00+02:00')
const since = now - 48 * H
const stamp = ms => ({ toMillis: () => ms })

const lead = (over = {}) => ({
    phone: '972501234567',
    createdAt: stamp(now - 5 * H),
    lastInboundAt: stamp(now - 4 * H),
    stage: 'offer_sent',
    turns: [
        { role: 'user', text: 'כמה זה עולה' },
        { role: 'assistant', text: '990 ₪ כולל משלוח. היום 190 ₪. לשלוח קישור לתשלום?' },
    ],
    ...over,
})
const block = (over, options = {}) => nudgeBlock(lead(over), { nowMs: now, sinceMs: since, ownerPhone: '972520000000', ...options })
const said = text => ({ turns: [{ role: 'user', text }, { role: 'assistant', text: 'תשובה' }] })

describe('who gets the one follow-up', () => {
    it('is a new lead who has been quiet for a few hours', () => {
        expect(block()).toBeNull()
    })
    it.each([
        ['wrote before the follow-up was switched on', { createdAt: stamp(since - H) }, 'before-start'],
        ['has no known first contact', { createdAt: undefined }, 'before-start'],
        ['already had it', { nudge: { status: 'sent' } }, 'already-nudged'],
        ['had it fail', { nudge: { status: 'failed' } }, 'already-nudged'],
        ['is being handled by the owner', { human: true }, 'human'],
        ['was handled by the owner days ago', { human: false, humanSince: stamp(now - 90 * H) }, 'human'],
        ['is a customer with a book', { weddingId: 'abc' }, 'customer'],
        ['came from the order records', { customerSource: 'order-backfill' }, 'customer'],
        ['paid', { paymentVerified: true }, 'paid'],
        ['is waiting for a sign sample', { designSample: { status: 'received' } }, 'sample'],
        ['is closed as won', { stage: 'closed_won' }, 'stage'],
        ['is closed as lost', { stage: 'closed_lost' }, 'stage'],
        ['is waiting for a person', { stage: 'handoff' }, 'stage'],
        ['said later', { stage: 'commit_later' }, 'stage'],
        ['asked to be left until later', { customerDeferred: true }, 'deferred'],
        ['picked a day to talk', { customerCallbackAt: '2026-12-05' }, 'deferred'],
        ['was promised a callback', { callbackPromised: '2026-12-05' }, 'deferred'],
        ['the owner holds, from a review in shadow', { reviewHold: { sinceMs: now - H } }, 'hold'],
        ['the owner holds inside the review', { review: { hold: true } }, 'hold'],
        ['already got a planned message, and sending was switched back to shadow', { reviewSends: [{ atMs: now - 30 * H, kind: 'text' }] }, 'already-written'],
        ['refused for good and then said thanks', { reviewOptedOutAtMs: now - 9 * H, turns: [{ role: 'user', text: 'תודה' }, { role: 'assistant', text: 'בשמחה' }] }, 'opted-out'],
        ['never wrote anything', { turns: [{ role: 'assistant', text: 'היי' }] }, 'no-message'],
        ['is still waiting for our answer', { turns: [{ role: 'user', text: 'ומה הגודל?' }] }, 'waiting-for-us'],
        ['wrote less than three hours ago', { lastInboundAt: stamp(now - 2 * H) }, 'too-soon'],
        ['is about to leave the 24 hour window', { lastInboundAt: stamp(now - 23.5 * H), createdAt: stamp(now - 30 * H) }, 'too-late'],
        ['has no time of last message', { lastInboundAt: undefined }, 'no-time'],
    ])('is not someone who %s', (_name, over, reason) => {
        expect(block(over)).toBe(reason)
    })
    it.each(['לא מעוניינים תודה', 'ויתרנו על זה', 'הסר', 'אפשר שתתקשרו אליי?', 'נחזור אליכם אחרי החגים', 'אני רוצה ספר ריק לכתוב ביד',
        'אעדכן אתכם', 'לא כרגע', 'נבדוק את זה בשבוע הבא', 'אחרי החג'])(
        'is not someone whose last words were "%s"', text => {
            expect(block(said(text))).toBe('said-no')
        })
    it.each(['מעוניינת', 'והברקוד מתי מגיע אליי', 'זה קצת יקר', 'מה הגודל?'])('still is after "%s"', text => {
        expect(block(said(text))).toBeNull()
    })
    it('is never the owner or the owner test chat', () => {
        expect(block({ phone: '972520000000' })).toBe('owner')
        expect(block({ phone: OWNER_TEST_PHONE })).toBe('owner')
    })
    it('is nobody while there is no start date', () => {
        expect(block({}, { sinceMs: 0 })).toBe('before-start')
    })
    it.each(['offered', 'sent'])('still is after a sign sample was %s', status => {
        expect(block({ designSample: { status } })).toBeNull()
    })
    it('reads times stored as numbers too', () => {
        expect(block({ createdAt: now - 5 * H, lastInboundAt: now - 4 * H })).toBeNull()
    })
})

describe('what it says', () => {
    it('gives someone who heard the price a light check-in with the offer and the album page (owner, 30.12)', () => {
        // Since 8.12.2026 these two are for a brit, which has no free book.
        const { variant, text } = nudgeMessage(lead({ eventType: 'brit' }))
        expect(variant).toBe('priced')
        expect(text).toBe([
            'היי 🙂 רק רציתי לבדוק אם אפשר לעזור במשהו נוסף.',
            'אם יש שאלה על הספר, על המחיר או על ההזמנה, אני כאן.',
            'אלבום 30×30 בכריכה קשה. פותחים את האלבום ב-190 ₪, ואת היתרה, 500 ₪, משלמים רק אחרי שראיתם ואישרתם הכל לפני ההדפסה. 690 ₪ בסך הכול, כולל משלוח עד הבית. ה-190 ₪ אינם מוחזרים.',
            'כל הפרטים: https://weddingtales.co.il/album/#price',
        ].join('\n'))
    })
    it('gives someone who has not asked the price the sample book and the offer', () => {
        const { variant, text } = nudgeMessage(lead({
            eventType: 'brit',
            stage: 'engaged',
            turns: [{ role: 'user', text: 'מעניין אותי' }, { role: 'assistant', text: 'מתי האירוע?' }],
        }))
        expect(variant).toBe('open')
        expect(text).toBe([
            // Works whether or not the link already went out in this chat.
            'היי 🙂 רק רציתי לבדוק אם אפשר לעזור במשהו נוסף.',
            'אם יש שאלה על הספר, על המחיר או על ההזמנה, אני כאן.',
            'הכי קל להבין איך זה נראה בדפדוף בספר לדוגמה: https://app.weddingtales.co.il/demo',
            'אלבום 30×30 בכריכה קשה. פותחים את האלבום ב-190 ₪, ואת היתרה, 500 ₪, משלמים רק אחרי שראיתם ואישרתם הכל לפני ההדפסה. 690 ₪ בסך הכול, כולל משלוח עד הבית. ה-190 ₪ אינם מוחזרים.',
            'כל הפרטים: https://weddingtales.co.il/album/#price',
        ].join('\n'))
    })
})

describe('the owner preview word', () => {
    it('is the whole message', () => {
        expect(isNudgePreviewCommand('תזכורת')).toBe(true)
        expect(isNudgePreviewCommand(' תזכורת! ')).toBe(true)
        expect(isNudgePreviewCommand('תזכורת למחר')).toBe(false)
        expect(isNudgePreviewCommand('')).toBe(false)
    })
})

describe('one unprompted message for each silence', () => {
    const asked = { role: 'user', text: 'מעניין אותי ספר ברכות', at: now - 20 * H }
    const answered = { role: 'assistant', text: 'מתי האירוע?', at: now - 20 * H + 5000 }
    it('lets the follow-up go after the answer alone', () => {
        expect(block({ turns: [asked, answered], lastInboundAt: stamp(now - 20 * H) })).toBeNull()
    })
    it('holds it when we already wrote to them on our own', () => {
        const ours = { role: 'assistant', text: 'רק שיהיה ברור איך זה עובד', at: now - 80 * 60 * 1000 }
        expect(block({ turns: [asked, answered, ours], lastInboundAt: stamp(now - 20 * H) })).toBe('already-followed-up')
    })
})
