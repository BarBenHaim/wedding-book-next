import { describe, expect, it } from 'vitest'
import { acceptsSamplePhoto, mitzvahKind, nameForSample, offerText, samplePhotoAck, shouldOfferSample } from '@/lib/salesAgent/designSamplesCore'

const DAY = 86_400_000
const NOW = Date.parse('2026-12-01T10:00:00Z')

describe('what the lead themselves wrote', () => {
    it.each([
        'בר מצווה', 'יש לנו בר-מצוה בפברואר', 'לבר מצווה של הבן שלי', 'הברמצווה בקרוב', 'ובר מצווה', 'bar mitzvah',
    ])('reads a bar mitzvah in "%s"', text => {
        expect(mitzvahKind([text])).toBe('bar')
    })

    it.each(['בת מצווה', 'לבת מצוה של הבת', 'bat mitzva'])('reads a bat mitzvah in "%s"', text => {
        expect(mitzvahKind([text])).toBe('bat')
    })

    it('knows when both were named', () => {
        expect(mitzvahKind(['בר מצווה', 'וגם בת מצווה'])).toBe('both')
    })

    it.each(['חתונה בקיץ', 'בשבת מצווה לבוא', 'הבר פתוח', 'מצווה גדולה', ''])('reads nothing in "%s"', text => {
        expect(mitzvahKind([text])).toBeNull()
    })
})

describe('the fixed offer', () => {
    it.each([['bar', 'הבן שלכם', 'בשבילו'], ['bat', 'הבת שלכם', 'בשבילה'], ['both', 'הילד שלכם', 'במיוחד']])('speaks of the right child (%s)', (kind, child, tail) => {
        const text = offerText(kind)

        expect(text).toContain(child)
        expect(text).toContain(tail)
        expect(text).toContain('ללא עלות')
        expect(text).toContain('בעזרת כלי עיצוב חיצוני')
        // Only what is true of our own storage is promised.
        expect(text).toContain('ומוחקים אותה אצלנו אחרי 30 יום')
        expect(text).not.toContain('?')
    })

    it('acknowledges a photo without promising a time', () => {
        expect(samplePhotoAck('bar')).toContain('קיבלתי את התמונה')
        expect(samplePhotoAck('bat')).toContain('שלה')
        expect(`${samplePhotoAck('bar')} ${samplePhotoAck('bat')}`).not.toMatch(/היום|מחר|דקות|שעות|בקרוב/)
    })
})

describe('when to offer', () => {
    const base = () => ({
        settings: { enabled: true, testPhones: [] },
        phone: '972500000001',
        mode: 'full_sales',
        lead: { isNew: false, stage: 'engaged', turns: [{ role: 'user', text: 'זה לבר מצווה' }, { role: 'assistant', text: 'מעולה' }] },
        incomingText: 'איך זה עובד',
        reply: { messages: ['ככה זה עובד.'], handoff: false, noReply: false, stage: 'engaged' },
        decision: { intent: 'general', nextBestAction: 'answer_then_qualify' },
    })
    const offered = change => {
        const input = base()
        change(input)
        return shouldOfferSample(input)
    }

    it('offers to an engaged lead who spoke of a bar mitzvah', () => {
        expect(shouldOfferSample(base())).toBe('bar')
    })

    it('hears it in the message that just arrived too', () => {
        expect(offered(i => { i.lead.turns[0].text = 'שלום'; i.incomingText = 'זה לבת מצווה' })).toBe('bat')
    })

    it('stays off unless switched on, except for a test phone', () => {
        expect(offered(i => { i.settings.enabled = false })).toBeNull()
        expect(offered(i => { i.settings = { enabled: false, testPhones: ['972500000001'] } })).toBe('bar')
    })

    it.each([
        ['the bot is not in full sales', i => { i.mode = 'opening_only' }],
        ['it was offered once already', i => { i.lead.designSample = { status: 'offered' } }],
        ['this is the first message', i => { i.lead = { isNew: true, stage: 'new', turns: [] } ; i.incomingText = 'בר מצווה' }],
        ['we have not answered yet', i => { i.lead.turns = [{ role: 'user', text: 'בר מצווה' }] }],
        ['only our own words named it', i => { i.lead.turns = [{ role: 'user', text: 'שלום' }, { role: 'assistant', text: 'בר מצווה?' }] }],
        ['the reply hands over', i => { i.reply.handoff = true }],
        ['nothing is being sent', i => { i.reply.noReply = true }],
        ['the reply is empty', i => { i.reply.messages = [] }],
        ['the lead asked to wait', i => { i.reply.customerDeferred = true }],
        ['the lead is about to pay', i => { i.reply.stage = 'ready_to_pay' }],
        ['the chat is closed', i => { i.lead.stage = 'closed_lost' }],
        ['they asked the price', i => { i.decision = { intent: 'price', nextBestAction: 'quote_price' } }],
        ['it is an objection', i => { i.decision = { intent: 'objection', nextBestAction: 'handle_objection' } }],
        ['a payment link goes out', i => { i.decision = { intent: 'general', nextBestAction: 'send_payment_link' } }],
        ['the demo link goes out', i => { i.decision = { intent: 'event_answer', nextBestAction: 'show_workflow' } }],
        ['pictures go out with the answer', i => { i.openingBundle = true }],
    ])('does not offer when %s', (_, change) => {
        expect(offered(change)).toBeNull()
    })
})

describe('which photo is an invited one', () => {
    const lead = (status, offeredAt = NOW - DAY) => ({ designSample: { status, offeredAt } })

    it.each(['offered', 'received'])('takes a picture while the offer is %s', status => {
        expect(acceptsSamplePhoto({ lead: lead(status), messageType: 'image', nowMs: NOW })).toBe(true)
    })

    it.each([
        ['no offer', {}, 'image'],
        ['a document', lead('offered'), 'document'],
        ['an offer two weeks old', lead('offered', NOW - 15 * DAY), 'image'],
        ['a sample already sent', lead('sent'), 'image'],
    ])('leaves %s to the usual handling', (_, who, messageType) => {
        expect(acceptsSamplePhoto({ lead: who, messageType, nowMs: NOW })).toBe(false)
    })
})

// 13.12: the first reply asks only for the child's name, and a name alone opens a sample.
describe('the name that opens a sample', () => {
    const asked = (extra = {}) => ({
        offer: 'mitzvah_990', designSample: { status: 'offered', kind: 'bar', offeredAt: 1 },
        turns: [{ role: 'user', text: 'היי' }, { role: 'assistant', text: 'איך קוראים לבן? שלחו את השם' }], ...extra,
    })
    const read = (incomingText, celebrantName, lead = asked()) => nameForSample({ lead, incomingText, celebrantName })

    it.each([
        ['איתמר', 'איתמר'],
        ['קוראים לו נועם 🙂', 'נועם'],
        ['יואב כהן', 'יואב כהן'],
        ['בן-ציון', 'בן-ציון'],
        ['איתמר, הוא אוהב כדורגל', 'איתמר'],
    ])('reads «%s»', (text, name) => {
        expect(read(text, name)).toBe(name)
    })

    // The older offer asked for the name too, and the name is now enough.
    it('reads it from a lead offered with the older words', () => {
        expect(read('איתמר', 'איתמר', asked({ turns: [{ role: 'assistant', text: offerText('bar') }] }))).toBe('איתמר')
    })

    it.each(['תודה', 'כן', 'לא', 'היי', 'מעניין', 'אוקיי', 'בסדר', 'אולי', 'סבבה', 'יקר'])('«%s» is not a name', word => {
        expect(read(word, word)).toBeNull()
    })

    it.each([
        ['the model read no name', 'איתמר', null],
        ['the name is not in their words', 'כמה זה עולה?', 'איתמר'],
        ['the name is only part of a word', 'אורחים', 'אור'],
        ['not Hebrew', 'Itamar', 'Itamar'],
        ['a whole sentence', 'אני אשלח לכם אחר כך את השם', 'אני אשלח לכם אחר כך את השם'],
    ])('nothing when %s', (_, text, name) => {
        expect(read(text, name)).toBeNull()
    })

    it.each([
        ['a lead on the standard track', asked({ offer: undefined })],
        ['a lead who was never offered one', asked({ designSample: undefined })],
        ['a request already open', asked({ designSample: { status: 'received' } })],
    ])('nothing for %s', (_, lead) => {
        expect(read('איתמר', 'איתמר', lead)).toBeNull()
    })
})

describe('a photo from a lead who was only asked for a name', () => {
    it('is told what happens to it', () => {
        const ack = samplePhotoAck('bar', { disclose: true })

        expect(ack).toContain('קיבלתי את התמונה')
        expect(ack).toContain('בעזרת כלי עיצוב חיצוני')
        expect(ack).toContain('אחרי 30 יום')
        expect(samplePhotoAck('bar')).not.toContain('30 יום')
    })
})
