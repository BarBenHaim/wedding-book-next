// On 30.11.2026 the bot told leads the paper is silk-finish premium and that a
// designer lays out every page. Neither is something the shop promises; the
// owner had both removed.
import { describe, expect, it } from 'vitest'
import { CATALOG } from '@/lib/salesAgent/catalog'
import { buildFollowUpPrompt, buildSystemPrompt } from '@/lib/salesAgent/prompt'
import { decideSalesTurn, enforceSalesReply } from '@/lib/salesAgent/decisionPolicy'

// "משי" alone sits inside words like "נמשיך", so the claim is matched whole.
const CLAIM = /גימור\s+משי|ידי\s+מעצב|מעצב\s+אצלנו|נייר\s+(?:פרימיום|עבה)/

describe('claims the shop does not make', () => {
    it('are in neither the catalogue nor what the model is told', () => {
        expect(JSON.stringify(CATALOG.PACKAGES)).not.toMatch(CLAIM)
        expect(JSON.stringify(CATALOG.FACTS)).not.toMatch(CLAIM)
        expect(buildSystemPrompt({}, '2026-11-30')).not.toMatch(CLAIM)
        expect(buildFollowUpPrompt({}, '2026-11-30')).not.toMatch(CLAIM)
    })

    const reply = (model, incomingText = 'ואיזה סוג דפים זה?') => {
        const lead = { isNew: false, stage: 'offer_sent', turns: [{ role: 'assistant', text: 'נייר פרימיום בגימור משי.' }] }
        return enforceSalesReply({ parsed: { messages: [model] }, decision: decideSalesTurn({ incomingText, lead }), lead, incomingText }).messages.join(' ')
    }

    it.each([
        'נייר פרימיום בגימור משי, עבה ונעים למגע, וכל עמוד מעוצב אצלנו על ידי מעצב לפני ההדפסה.',
        '22x22 ס״מ, כריכה קשה ונייר פרימיום בגימור משי.',
    ])('are replaced by the facts when the model repeats them: %s', model => {
        expect(reply(model)).toBe('הספר בכריכה קשה, בגודל 22x22 ס״מ.')
    })
    it('are cut out without losing the rest of the answer', () => {
        expect(reply('כל ברכה בעמוד משלה. כל עמוד מעוצב על ידי מעצב. אפשר לדפדף: https://app.weddingtales.co.il/demo'))
            .toBe('הספר בכריכה קשה, בגודל 22x22 ס״מ. כל ברכה בעמוד משלה. אפשר לדפדף: https://app.weddingtales.co.il/demo')
    })
    it('are not seen in a word that only contains silk', () => {
        const honest = 'על הנייר זה נראה טוב, ונמשיך משם.'
        expect(reply(honest, 'נשמע טוב')).toBe(honest)
    })
    it('leave an honest answer alone, a design called silk included', () => {
        const honest = 'יש כמה עיצובים, למשל משי שמפניה. בוחרים אחד לפני ההדפסה.'
        expect(reply(honest, 'אילו עיצובים יש?')).toBe(honest)
    })
})
