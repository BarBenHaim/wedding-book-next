import { describe, expect, it } from 'vitest'
import { draftMetaReply, toMessages } from '@/lib/metaInbox/draft'
import { fenceMetaAnswer, fenceText } from '@/lib/metaInbox/fence'
import { systemFor, triage, checkoutLink, PRICE_LINE } from '@/lib/metaInbox/playbook'

const model = text => async () => ({ text })

describe('triage', () => {
    it('drops a supplier pitch without a model call', async () => {
        // A real DM to weddingtales.il, 15.12.2026.
        const pitch = 'שלום, מה שלומכם?\nאני מבית דפוס ומפיק מוצרי פרסום לעסקים.\nאשמח לשלוח לכם הצעת מחיר משתלמת ללא התחייבות.\nמי אצלכם אחראי על הרכש והפרסום?'
        expect(triage(pitch)).toBe('ignore')
        const out = await draftMetaReply({ channel: 'instagram', kind: 'dm', text: pitch }, { callModel: () => { throw new Error('no call') } })
        expect(out.action).toBe('ignore')
        expect(out.ownerNote).toContain('לא ליד')
    })
    it('sends an existing order or a refund to the team', () => {
        expect(triage('שילמתי ולא קיבלתי מייל')).toBe('team')
        expect(triage('אפשר לקבל החזר?')).toBe('team')
        expect(triage('כמה זה עולה?')).toBe(null)
    })
    it('an empty message is not answered', async () => {
        const out = await draftMetaReply({ kind: 'dm', text: '' }, { callModel: model('{}') })
        expect(out.action).toBe('ignore')
    })
})

describe('the fence', () => {
    it('lets through the 30.12 offer and the one link', () => {
        expect(fenceText(`${PRICE_LINE}\n${checkoutLink()}`)).toBeTruthy()
    })
    it('blocks the old prices, free, QR and the old size', () => {
        expect(fenceText('המחיר 792 ₪ עד 31.1')).toBe(null)
        expect(fenceText('המחיר 990 ₪')).toBe(null)
        expect(fenceText('פותחים ספר בחינם')).toBe(null)
        expect(fenceText('האורחים סורקים QR')).toBe(null)
        expect(fenceText('ספר 22x22 בכריכה קשה')).toBe(null)
        expect(fenceText('אלבום 30x30 פרימיום')).toBe(null)
        expect(fenceText('אלבום בגודל 30 ס״מ')).toBe(null)
    })
    it('blocks another link, a promise and a person', () => {
        expect(fenceText('כנסו ל https://example.com')).toBe(null)
        expect(fenceText('אבדוק ואחזור אליכם')).toBe(null)
        expect(fenceText('כאן בר מהצוות')).toBe(null)
    })
    it('keeps a date and bar/bat mitzvah', () => {
        expect(fenceText('מזל טוב על הבר/בת מצווה! מתי האירוע, ב-12 בפברואר?')).toBeTruthy()
    })
    it('a public comment reply leaves the price out and points to the site (owner, 31.12)', () => {
        const priced = fenceMetaAnswer(JSON.stringify({ public: 'היי, 690 ₪ הכול כלול. שלחו הודעה', private: 'היי' }), 'comment')
        expect(priced.team).toBe(true)
        const site = fenceMetaAnswer(JSON.stringify({ public: 'היי! כל הפרטים באתר weddingtales.co.il/album 💙', private: 'היי' }), 'comment')
        expect(site.publicReply).toBe('היי! כל הפרטים באתר weddingtales.co.il/album 💙')
        const other = fenceMetaAnswer(JSON.stringify({ public: 'פרטים באתר example.co.il', private: 'היי' }), 'comment')
        expect(other.team).toBe(true)
    })

    it('a public comment reply carries no link', () => {
        const out = fenceMetaAnswer(JSON.stringify({ public: `פרטים כאן ${checkoutLink()}`, private: 'היי' }), 'comment')
        expect(out.team).toBe(true)
    })
    it('a model that hands off stays handed off', () => {
        expect(fenceMetaAnswer('{"team":true,"why":"הזמנה קיימת"}', 'dm')).toEqual({ team: true, why: 'הזמנה קיימת' })
        expect(fenceMetaAnswer('not json', 'dm').team).toBe(true)
    })
})

describe('draftMetaReply', () => {
    it('a DM answer comes back with an owner note', async () => {
        const reply = `כאן טלי, העוזרת הדיגיטלית של Wedding Tales 🤍 ${PRICE_LINE} לאיזה אירוע זה, ומתי?`
        const out = await draftMetaReply({ channel: 'instagram', kind: 'dm', text: 'כמה עולה?', username: 'someone' }, { callModel: model(JSON.stringify({ reply })) })
        expect(out.action).toBe('reply')
        expect(out.reply).toBe(reply)
        expect(out.ownerNote).toContain('@someone')
    })
    it('a comment gets a public and a private answer', async () => {
        const answer = { public: 'היי! כל הפרטים והמחיר באתר weddingtales.co.il/album, ומוזמנים לשלוח לנו הודעה פרטית 🤍', private: `היי, כאן טלי מ-Wedding Tales. לפתיחת האלבום: ${checkoutLink()}` }
        const out = await draftMetaReply({ kind: 'comment', text: 'מחיר?' }, { callModel: model(JSON.stringify(answer)) })
        expect(out.action).toBe('comment')
        expect(out.publicReply).toBe(answer.public)
        expect(out.privateReply).toBe(answer.private)
    })
    it('a blocked answer goes to the team, never out', async () => {
        const out = await draftMetaReply({ kind: 'dm', text: 'יש הנחה?' }, { callModel: model('{"reply":"יש לנו מבצע: 590 ₪"}') })
        expect(out.action).toBe('team')
    })
    it('a model error goes to the team', async () => {
        const out = await draftMetaReply({ kind: 'dm', text: 'היי' }, { callModel: async () => { throw new Error('down') } })
        expect(out.action).toBe('team')
    })
    it('introduces herself only on the first contact', () => {
        expect(systemFor('dm', { firstContact: true })).toContain('כאן טלי')
        expect(systemFor('dm', { firstContact: false })).not.toContain('בהודעה הראשונה')
    })
})

describe('toMessages', () => {
    it('starts with the person and alternates', () => {
        const msgs = toMessages([{ from: 'us', text: 'היי' }, { from: 'them', text: 'Johana' }, { from: 'them', text: '054' }], 'כמה?')
        expect(msgs[0].role).toBe('user')
        expect(msgs.map(m => m.role)).toEqual(['user'])
        expect(msgs[0].content).toBe('Johana\n054\nכמה?')
    })
})
