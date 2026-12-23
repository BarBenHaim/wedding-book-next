// Hard checks on a proactive lead message, before anything is sent. Pure rules,
// invented data only: no real names, numbers or lead lines.
import { describe, expect, it } from 'vitest'
import { OPT_OUT_LINE, checkReviewMessage } from '@/lib/salesAgent/leadReviewChecks'
import { MITZVAH_OFFER } from '@/lib/salesAgent/mitzvahTrack'

const CLEAN = 'היי, רציתי לבדוק אם יש משהו שאפשר לעזור בו בנוגע לספר 🙂'

const lead = (over = {}) => ({
    phone: '972500000111',
    stage: 'engaged',
    eventType: 'birthday',
    turns: [
        { role: 'user', text: 'שלום, מתעניינת בספר ברכות ליום הולדת' },
        { role: 'assistant', text: 'שמחים לעזור, מתי האירוע?' },
    ],
    ...over,
})
const mitzvah = (over = {}) => lead({
    offer: MITZVAH_OFFER,
    eventType: 'bar_mitzvah',
    turns: [
        { role: 'user', text: 'שלום, מתעניינת בספר ברכות לבר מצווה' },
        { role: 'assistant', text: 'שמחים לעזור, איך קוראים לחוגג?' },
    ],
    ...over,
})
const lastSaid = (text, over = {}) => lead({
    turns: [
        { role: 'user', text: 'שלום' },
        { role: 'assistant', text: 'היי, איך אפשר לעזור?' },
        { role: 'user', text },
    ],
    ...over,
})

const failed = (text, who = lead(), options) => checkReviewMessage(text, who, options).failed

describe('a clean message', () => {
    it('passes a one-line Hebrew check-in', () => {
        expect(checkReviewMessage(CLEAN, lead())).toEqual({ ok: true, failed: [] })
    })

    it('passes with no lead record at all', () => {
        expect(checkReviewMessage(CLEAN, null)).toEqual({ ok: true, failed: [] })
        expect(checkReviewMessage(CLEAN)).toEqual({ ok: true, failed: [] })
    })

    it('passes a question that names the event date', () => {
        expect(checkReviewMessage('מתי האירוע? אשמח לדעת כדי שאוכל לעזור.', lead()).ok).toBe(true)
    })

    it('lets a short brand token and the QR word through', () => {
        expect(checkReviewMessage('היי, כאן Wedding Tales, רציתי לשאול אם הספר עם ה-QR מתאים לכם', lead()).ok).toBe(true)
    })
})

describe('empty', () => {
    it.each([['empty string', ''], ['spaces only', '   \n '], ['null', null], ['undefined', undefined], ['a number', 42]])(
        'fails %s and nothing else',
        (_label, text) => {
            expect(checkReviewMessage(text, lead())).toEqual({ ok: false, failed: ['empty'] })
        },
    )
})

describe('price', () => {
    it('fails a catalog price the lead did not ask about', () => {
        const result = checkReviewMessage('הספר עולה 690 ₪ בלבד', lead())
        expect(result.ok).toBe(false)
        expect(result.failed).toContain('price')
    })

    it.each([['690'], ['990'], ['90'], ['600'], ['290'], ['190'], ['180'], ['300'], ['100']])(
        'fails the bare catalog number %s when nobody asked',
        number => {
            expect(failed(`שימו לב, ${number} זה המספר`, lead())).toContain('price')
        },
    )

    it('does not read 90 inside 690, nor inside a date or a longer number', () => {
        expect(failed('האירוע ב-12.90.2027', lead())).not.toContain('price')
        expect(failed('הטלפון הוא 0500000690', lead())).not.toContain('price')
    })

    it('passes a catalog price when the last user turn asks the price', () => {
        expect(failed('הספר עולה 690 ₪ בסך הכול', lastSaid('כמה זה עולה?'))).not.toContain('price')
    })

    it('passes a catalog price after a bare "כמה" or a price word', () => {
        expect(failed('הספר עולה 690 ₪', lastSaid('כמה?'))).not.toContain('price')
        expect(failed('הספר עולה 690 ₪', lastSaid('אשמח לדעת מה המחיר'))).not.toContain('price')
    })

    it('reads only the last user turn: an old price question does not unlock it', () => {
        const who = lead({
            turns: [
                { role: 'user', text: 'כמה זה עולה?' },
                { role: 'assistant', text: 'זה 690 ₪' },
                { role: 'user', text: 'תודה, אחשוב על זה' },
            ],
        })
        expect(failed('עדיין 690 ₪ אם תרצו', who)).toContain('price')
    })

    it('fails a currency amount that is not in the catalog, even when asked', () => {
        const who = lastSaid('כמה זה עולה?')
        expect(failed('בשבילכם 550 ₪', who)).toContain('price')
        expect(failed('בשבילכם 550 שקלים', who)).toContain('price')
        expect(failed('בשבילכם 550 ש"ח', who)).toContain('price')
        expect(failed('בשבילכם 1,200 ₪', who)).toContain('price')
    })

    it('fails a made-up amount named as the price, with no currency mark', () => {
        expect(failed('המחיר הוא 800', lastSaid('כמה זה עולה?'))).toContain('price')
    })

    it('fails a bare currency mark with a catalog number when nobody asked', () => {
        expect(failed('₪690', lead())).toContain('price')
    })

    it.each([
        ['a payment with no currency mark', 'תשלום של 450'],
        ['a bare amount after a preposition', 'הספר ב-800'],
        ['a rate word', 'התעריף הוא 520 למשפחה'],
    ])('fails a made-up amount: %s', (_label, text) => {
        expect(failed(text, lastSaid('כמה זה עולה?'))).toContain('price')
        expect(failed(text, lead())).toContain('price')
    })

    it('fails a decimal amount even when its cents look like a catalog price', () => {
        expect(failed('99.90 ₪', lastSaid('כמה זה עולה?'))).toContain('price')
        expect(failed('99,90 שקלים', lastSaid('כמה זה עולה?'))).toContain('price')
    })

    it.each([
        ['שש מאות תשעים שקלים'],
        ['אלף שקל'],
        ['מאתיים ש"ח'],
        ['חמש מאות ושמונים שקל'],
    ])('fails a sum spelled out in words: %s', text => {
        expect(failed(`הספר עולה ${text}`, lastSaid('כמה זה עולה?'))).toContain('price')
    })

    it('still lets a year, a date, a time and a phone number through', () => {
        const text = 'האירוע ב-2027, בשעה 18:30, ב-12.10.2027. להתקשר ל-0500000123'
        expect(failed(text, lead())).not.toContain('price')
    })

    it('does not read spelled-out numbers without a currency word as a sum', () => {
        expect(failed('יש לכם שלוש שאלות? נשמח לשמוע עוד', lead())).not.toContain('price')
    })

    it('does not mistake an ordinary small number for a price', () => {
        expect(failed('יש לכם עוד 3 שאלות? אפשר גם עד 5 תמונות', lead())).not.toContain('price')
    })
})

describe('free-link', () => {
    it('fails the free-book link', () => {
        const result = checkReviewMessage('פותחים כאן https://app.weddingtales.co.il/start', lead())
        expect(result.ok).toBe(false)
        expect(result.failed).toContain('free-link')
    })

    it.each([
        ['a scheme-less start link', 'כאן: app.weddingtales.co.il/start'],
        ['a bare /start path', 'היכנסו ל-/start ותתחילו'],
        ['an http link', 'הנה http://example.com/page'],
        ['an https link to another page', 'ראו כאן https://example.org'],
        ['a www link', 'ראו www.example.com'],
        ['a wa.link short link', 'כתבו לנו ב-wa.link/abc123'],
    ])('fails %s', (_label, text) => {
        expect(failed(text, lead())).toContain('free-link')
    })

    it('does not mistake an ordinary sentence for a link', () => {
        expect(failed('התחלנו בסוף השבוע, ואז התחילו הברכות. מה שלומכם?', lead())).not.toContain('free-link')
    })
})

describe('discount', () => {
    it.each([['הנחה'], ['בהנחה מיוחדת'], ['ההנחות'], ['מתנה'], ['במתנה'], ['מבצע'], ['בחינם'], ['קופון']])(
        'fails the word %s',
        word => {
            expect(failed(`יש לנו ${word} בשבילכם`, lead())).toContain('discount')
        },
    )

    it.each([
        ['מחיר מיוחד'], ['המחיר המוזל'], ['מחיר מוזל'], ['מוזל'], ['הוזל'], ['בונוס'], ['שי'],
        ['על חשבוננו'], ['חצי מחיר'], ['אחוזים'], ['אחוז'],
    ])('fails the non-numeric special offer: %s', word => {
        expect(failed(`אצלנו ${word} בשבילכם`, lead())).toContain('discount')
    })

    it('fails a percent sign', () => {
        expect(failed('יש 20% לכם', lead())).toContain('discount')
    })

    it('still passes an ordinary check-in and a word that only resembles an offer', () => {
        expect(failed('איך אפשר לעזור?', lead())).toEqual([])
        expect(failed('נשמח לשלוח הנחיות לצילום התמונות, בלי לחץ', lead())).not.toContain('discount')
    })

    it('does not flag a word that only contains the letters', () => {
        expect(failed('הנחיות לשליחת תמונות מצורפות בעמוד', lead())).not.toContain('discount')
    })
})

describe('stands', () => {
    it.each([['מעמדים'], ['המעמדים'], ['סטנדים'], ['12 מעמדים שולחניים']])(
        'fails %s when nobody asked',
        word => {
            expect(failed(`אפשר להוסיף גם ${word}`, lead())).toContain('stands')
        },
    )

    it('passes when the lead asked about stands in the last turn', () => {
        expect(failed('המעמדים הם תוספת בתשלום', lastSaid('ומה עם המעמדים?'))).not.toContain('stands')
    })

    it('passes when the lead asked about stands one turn earlier', () => {
        const who = lead({
            turns: [
                { role: 'user', text: 'יש גם סטנדים?' },
                { role: 'assistant', text: 'כן, בתוספת' },
                { role: 'user', text: 'אוקיי' },
            ],
        })
        expect(failed('לגבי הסטנדים, כתבו לי אם תרצו', who)).not.toContain('stands')
    })

    it('does not let an old mention from long ago unlock it', () => {
        const who = lead({
            turns: [
                { role: 'user', text: 'מה זה מעמדים?' },
                { role: 'assistant', text: 'מעמד לשלט' },
                { role: 'user', text: 'הבנתי' },
                { role: 'assistant', text: 'מעולה' },
                { role: 'user', text: 'נחזור אליכם' },
                { role: 'assistant', text: 'בסדר' },
                { role: 'user', text: 'תודה' },
            ],
        })
        expect(failed('חשבתם על המעמדים?', who)).toContain('stands')
    })
})

describe('delivery-promise', () => {
    it.each([
        ['נגיע בזמן'],
        ['הספר יגיע עד האירוע'],
        ['הספר יגיע לפני האירוע'],
        ['תוך 14 ימים הספר אצלכם'],
        ['תוך שבועיים תקבלו אותו'],
        ['14 ימי עסקים'],
        ['המשלוח יהיה מוכן עד ה-10 לחודש'],
        ['נדאג שיהיה בזמן לאירוע'],
        ['נשלח אליכם תוך שבוע'],
    ])('fails "%s"', text => {
        const result = checkReviewMessage(`${text} 🙂`, lead())
        expect(result.ok).toBe(false)
        expect(result.failed).toContain('delivery-promise')
    })

    it('passes a question about timing, which promises nothing', () => {
        expect(failed('מתי האירוע אצלכם? כדי להתאים לו את הלו"ז.', lead())).not.toContain('delivery-promise')
    })
})

describe('not-hebrew', () => {
    it('fails an English sentence', () => {
        const result = checkReviewMessage('Hi, just checking in about the book', lead())
        expect(result.ok).toBe(false)
        expect(result.failed).toContain('not-hebrew')
    })

    it('fails a message that is mostly Latin around one Hebrew word', () => {
        expect(failed('Hello there, how are you doing today? שלום', lead())).toContain('not-hebrew')
    })

    it('fails text with no Hebrew letters at all, such as an emoji', () => {
        expect(failed('🙂🙂', lead())).toContain('not-hebrew')
    })

    it('fails Arabic script', () => {
        expect(failed('مرحبا، كيف حالك', lead())).toContain('not-hebrew')
    })
})

describe('repeat', () => {
    const earlier = 'היי, רציתי לבדוק אם אפשר לעזור במשהו לגבי הספר'
    const who = lead({
        turns: [
            { role: 'user', text: 'שלום' },
            { role: 'assistant', text: earlier },
            { role: 'user', text: 'תודה' },
        ],
    })

    it('fails the same text as an earlier assistant turn', () => {
        const result = checkReviewMessage(earlier, who)
        expect(result.ok).toBe(false)
        expect(result.failed).toContain('repeat')
    })

    it('folds whitespace, punctuation, emoji and case', () => {
        expect(failed('  היי,   רציתי לבדוק אם אפשר לעזור במשהו לגבי הספר!!! 🙂 ', who)).toContain('repeat')
    })

    it('fails when an earlier message already contained the whole text', () => {
        const longer = lead({
            turns: [
                { role: 'assistant', text: 'שלום וברוכים הבאים. רציתי לבדוק אם אפשר לעזור במשהו לגבי הספר. תכתבו לי כאן' },
                { role: 'user', text: 'תודה' },
            ],
        })
        expect(failed('רציתי לבדוק אם אפשר לעזור במשהו לגבי הספר', longer)).toContain('repeat')
    })

    it('does not compare against the lead own words', () => {
        const echo = lead({ turns: [{ role: 'user', text: CLEAN }] })
        expect(failed(CLEAN, echo)).not.toContain('repeat')
    })

    it('passes a short text that merely appears inside a long earlier one', () => {
        const longer = lead({
            turns: [{ role: 'assistant', text: 'שמחים לעזור, מתי האירוע? כתבו לי כאן ונמשיך משם' }],
        })
        expect(failed('כתבו לי', longer)).not.toContain('repeat')
    })

    it('passes a different message', () => {
        expect(failed(CLEAN, who)).not.toContain('repeat')
    })
})

describe('mitzvah-offer', () => {
    it('fails a price for a mitzvah lead who did not ask', () => {
        const result = checkReviewMessage('הספר עולה 990 ₪', mitzvah())
        expect(result.ok).toBe(false)
        expect(result.failed).toContain('mitzvah-offer')
    })

    it('fails a price even when the mitzvah lead asked: this track gets a check-in only', () => {
        const result = checkReviewMessage('הספר עולה 990 ₪', mitzvah({
            turns: [{ role: 'user', text: 'כמה זה עולה?' }],
        }))
        expect(result.ok).toBe(false)
        expect(result.failed).toContain('mitzvah-offer')
        expect(result.failed).not.toContain('price')
    })

    it.each([['מבצע'], ['הצעה'], ['מחירים'], ['חבילה']])('fails the word %s', word => {
        expect(failed(`יש לנו ${word} שיכול להתאים`, mitzvah())).toContain('mitzvah-offer')
    })

    it('does not apply to a lead who is not on the mitzvah track', () => {
        expect(failed('יש לנו חבילה שיכולה להתאים', lead())).not.toContain('mitzvah-offer')
    })

    it('passes a plain check-in for a mitzvah lead', () => {
        expect(checkReviewMessage('היי, מזל טוב! רציתי לשאול אם יש משהו שאפשר לעזור בו 🙂', mitzvah()))
            .toEqual({ ok: true, failed: [] })
    })

    it('does not treat a lead whose last words name a birthday as a mitzvah lead', () => {
        const who = mitzvah({ turns: [{ role: 'user', text: 'בעצם זה ליום הולדת' }] })
        expect(failed('יש לנו הצעה שיכולה להתאים', who)).not.toContain('mitzvah-offer')
    })
})

describe('multiline-template', () => {
    const asTemplate = { asTemplate: true }

    it('flags a newline only when the message goes into the template', () => {
        const text = 'היי, מה שלומכם?\nרציתי לבדוק אם יש משהו שאפשר לעזור בו'
        expect(failed(text, lead())).not.toContain('multiline-template')
        const result = checkReviewMessage(text, lead(), asTemplate)
        expect(result.ok).toBe(false)
        expect(result.failed).toContain('multiline-template')
    })

    it.each([['a tab', 'היי,\tרציתי לבדוק'], ['a carriage return', 'היי,\rרציתי לבדוק'], ['a long run of spaces', 'היי,     רציתי לבדוק']])(
        'flags %s',
        (_label, text) => {
            expect(failed(text, lead(), asTemplate)).toContain('multiline-template')
        },
    )

    it('flags a message too long for one line', () => {
        const long = `${CLEAN} ${'ועוד מילה '.repeat(40)}`
        expect(failed(long, lead(), asTemplate)).toContain('multiline-template')
        expect(failed(long, lead())).not.toContain('multiline-template')
    })

    it('passes a short one-line check-in with the opt-out line', () => {
        const text = `${CLEAN} אם זה כבר לא רלוונטי, אפשר לכתוב לי ולא אחזור`
        expect(checkReviewMessage(text, lead(), asTemplate)).toEqual({ ok: true, failed: [] })
    })
})

describe('several failures at once', () => {
    it('lists every code that applies', () => {
        const result = checkReviewMessage('מבצע! 550 ₪ ומעמדים https://example.com', lead())
        expect(result.ok).toBe(false)
        expect(result.failed).toEqual(expect.arrayContaining(['price', 'discount', 'stands', 'free-link']))
    })

    it('never repeats a code', () => {
        const { failed: list } = checkReviewMessage('הנחה מתנה מבצע 690 ₪ 550 ₪', mitzvah())
        expect(new Set(list).size).toBe(list.length)
    })
})

describe('the last review of the checks', () => {
    it.each(['bar_mitzvah', 'bat_mitzvah'])('holds a %s lead without the offer mark to a check-in only, price asked or not', eventType => {
        const asked = lastSaid('כמה זה עולה?', { eventType })
        expect(failed('הספר עולה 690 ₪', asked)).toEqual(['mitzvah-offer'])
        expect(failed('אפשר לשלוח לכם הצעה', asked)).toEqual(['mitzvah-offer'])
        expect(failed(CLEAN, asked)).toEqual([])
        expect(failed('הספר עולה 690 ₪', lastSaid('כמה זה עולה?', { event: eventType, eventType: undefined }))).toEqual(['mitzvah-offer'])
    })

    it('still lets a birthday lead who asked hear a catalog price', () => {
        expect(failed('הספר עולה 690 ₪', lastSaid('כמה זה עולה?'))).toEqual([])
    })

    it.each([
        'הספר יגיע בשבוע הבא',
        'הכול יגיע בקרוב',
        'הספר מגיע אליכם מחר',
        'אל דאגה, נספיק',
        'אנחנו נספיק להכין לכם את הספר',
        'נעמוד בזמנים בלי בעיה',
        'הספר יהיה מוכן עד החגיגה',
        'הספר יהיה מוכן',
        'הספרים יהיו אצלכם לחגיגה',
        'נשלח לך עד יום חמישי',
        'נשלח לך השבוע את הספר',
        'הספר מוכן בזמן',
    ])('fails a promise about time with no number in it: %s', text => {
        expect(failed(text)).toEqual(['delivery-promise'])
    })

    it.each([
        ['a bit.ly link', 'אפשר להציץ כאן bit.ly/abc'],
        ['a tinyurl link', 'אפשר להציץ כאן tinyurl.com/abc'],
        ['tinyurl with no ending', 'אפשר להציץ ב tinyurl'],
        ['a wa.me link', 'אפשר לכתוב כאן wa.me/123'],
        ['another shortener', 'אפשר להציץ כאן cutt.ly/abc'],
        ['the start path glued to a Hebrew letter', 'אפשר להיכנס ל/start'],
        ['the start path inside a longer address', 'אפשר להציץ כאן app.weddingtales.co.il/start?x=1'],
        ['a longer path with start in it', 'אפשר להיכנס אל /he/start/now'],
        ['the bare word', 'אפשר להיכנס אל start'],
    ])('fails %s', (_name, text) => {
        expect(failed(text)).toContain('free-link')
    })

    it.each(['יש גם עמדות לשולחנות', 'חשבתם על העמדות?', 'אפשר להוסיף מעמד', 'המעמד מתאים לשולחן', 'יש מעמד חגיגי לשולחן', 'אפשר להוסיף עמדה לאירוע'])(
        'fails the stands under another name: %s', text => {
            expect(failed(text)).toEqual(['stands'])
        })

    it.each(['איך מתקדמות ההכנות למעמד העלייה לתורה?', 'מה שלומכם לקראת מעמד החופה?'])('lets the ceremony through: %s', text => {
        expect(failed(text)).toEqual([])
    })

    it('does not read a word about a ceremony as a question about the stands', () => {
        expect(failed('חשבתם על המעמדים?', lastSaid('היה מעמד מרגש'))).toEqual(['stands'])
    })

    it('leaves our own closing line and a plain check-in alone', () => {
        expect(failed(`${CLEAN} ${OPT_OUT_LINE}`)).toEqual([])
        expect(failed('היי, רציתי לבדוק אם נשארה שאלה על הספר')).toEqual([])
        expect(failed('הספקתם לחשוב על הספר?')).toEqual([])
    })
})
