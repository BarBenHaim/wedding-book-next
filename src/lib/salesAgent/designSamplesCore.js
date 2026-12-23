// The pure rules of the free sign sample: whom to offer it, the fixed words,
// and which photo answers the offer. No Firebase here.
// Design: docs/superpowers/specs/2026-11-25-lead-design-samples-design.md

export const OFFER_WINDOW_MS = 14 * 86_400_000

// Hebrew letters that attach to the front of a word. "ש" is allowed only before
// "בר", so that "שבת מצווה" is not read as a bat mitzvah.
const MITZVAH = /(?:^|[^א-ת])(?:[והבלכמ]{0,3}|ש(?=בר))(בר|בת)[\s\-־'"׳]*ה?מצוו?ה(?![א-ת])/g

// Only the lead's own words count: the stored event type can be wrong.
export function mitzvahKind(texts) {
    const found = new Set()
    for (const raw of texts || []) {
        const text = String(raw || '')
        for (const match of text.matchAll(MITZVAH)) found.add(match[1] === 'בר' ? 'bar' : 'bat')
        // «בר/בת מצווה» names neither: the pattern above sees only the second word.
        if (/(?<![א-ת])ל?בר\s*(?:\/|או\s)\s*בת[\s\-־]*ה?מצוו?ה/.test(text)) found.add('bar').add('bat')
        if (/\bbar\s*mitzva/i.test(text)) found.add('bar')
        if (/\bbat\s*mitzva/i.test(text)) found.add('bat')
    }
    if (found.size > 1) return 'both'
    return found.values().next().value || null
}

const CHILD = {
    bar: { who: 'הבן שלכם', of: 'שלו', likes: 'הוא אוהב', forThem: 'במיוחד בשבילו' },
    bat: { who: 'הבת שלכם', of: 'שלה', likes: 'היא אוהבת', forThem: 'במיוחד בשבילה' },
    both: { who: 'הילד שלכם', of: 'שלו', likes: 'אוהבים', forThem: 'במיוחד' },
}
const child = kind => CHILD[kind] || CHILD.both

const PHOTO_PROMISE = 'אנחנו משתמשים בתמונה רק להכנת הדוגמה, בעזרת כלי עיצוב חיצוני, ומוחקים אותה אצלנו אחרי 30 יום.'

// Fixed words Lord approves. Never written by a model.
export function offerText(kind) {
    const c = child(kind)
    return `אפשר גם לראות איך שלט "ברכו את" ייראה עם ${c.who}: שלחו כאן תמונה ${c.of}, את השם ומה ${c.likes}, `
        // Promise only what is true of our own storage.
        + `ונעצב דוגמה ${c.forThem}, ללא עלות. ${PHOTO_PROMISE}`
}

// `disclose`: the lead was asked for a name only, so this is the first word about their photo.
export function samplePhotoAck(kind, { disclose = false } = {}) {
    const c = child(kind)
    const words = `קיבלתי את התמונה, תודה. אם עוד לא כתבתם, שלחו גם את השם ${c.of} ומה ${c.likes}. את הדוגמה נשלח לכאן כשתהיה מוכנה.`
    return disclose ? `${words} ${PHOTO_PROMISE}` : words
}

// 13.12.2026, the owner: the sample is made from the child's name alone.
const NAME = /^[א-ת]([א-ת׳״'\- ]*[א-ת׳'])?$/
export const NOT_A_NAME = new Set(('תודה כן לא היי הי שלום מעניין אוקיי אוקי בסדר אולי סבבה יקר מעולה אחלה סגור יופי מגניב וואו '
    + 'נשמח אשמח טוב נחמד ברור בטח רגע בהמשך עדיין עוד תמונה שלט ספר מצווה מחיר כמה מה איך מתי למה איפה תאריך '
    + 'שם ילד ילדה אין יש נחשוב חושבים נדבר מחר היום לפני אחרי באירוע בחגיגה כבר גם שניהם שתיהן מעמדים').split(' '))

// The name the model read (`celebrantName`), only when it stands in the lead's own words. Every offer
// made to a lead on the track asked for the name, the older photo wording too.
export function nameForSample({ lead, incomingText = '', celebrantName }) {
    if (!lead?.offer || lead.designSample?.status !== 'offered') return null
    const name = String(celebrantName || '').trim().replace(/ {2,}/g, ' ')
    const words = name.split(' ')
    if (name.length > 24 || words.length > 3 || !NAME.test(name) || words.some(word => NOT_A_NAME.has(word))) return null
    return new RegExp(`(?<![א-ת])${name}(?![א-ת])`).test(incomingText) ? name : null
}

export const SAMPLE_CAPTION = 'הנה הדוגמה שעיצבנו במיוחד ✨ זו דוגמה להמחשה.'

// Turns where a sample offer does not get in the way of the sale. Not the
// demo link turn: that one already asks the lead to try something.
const OFFER_ACTIONS = new Set(['answer_then_qualify', 'answer', 'show_proof', 'explain_how'])
const NO_OFFER_STAGES = new Set(['handoff', 'closed_won', 'closed_lost', 'ready_to_pay', 'commit_later'])
const NO_OFFER_INTENTS = new Set(['price', 'objection'])

// The kind of child to offer a sample for, or null.
export function shouldOfferSample({ settings, phone, mode, lead = {}, incomingText = '', reply = {}, decision = {}, openingBundle = false }) {
    const allowed = settings?.enabled === true || (settings?.testPhones || []).includes(phone)
    // With pictures and a closing line after the answer, the offer would be buried.
    if (!allowed || mode !== 'full_sales' || lead.designSample) return null
    const turns = Array.isArray(lead.turns) ? lead.turns : []
    // 12.12.2026: on the bar/bat mitzvah track (lead.offer) the owner offers the sample with the first reply.
    if (lead.offer && decision.nextBestAction === 'first_touch') {
        return reply.messages?.length && !reply.handoff && !reply.noReply ? mitzvahKind([incomingText]) || lead.adKind || null : null
    }
    if (openingBundle) return null
    if (lead.isNew === true || !turns.some(turn => turn.role === 'assistant')) return null
    if (!reply.messages?.length || reply.handoff || reply.noReply || reply.customerDeferred) return null
    if (NO_OFFER_STAGES.has(reply.stage) || NO_OFFER_STAGES.has(lead.stage)) return null
    if (!OFFER_ACTIONS.has(decision.nextBestAction) || NO_OFFER_INTENTS.has(decision.intent)) return null
    return mitzvahKind([...turns.filter(turn => turn.role === 'user').map(turn => turn.text), incomingText])
}

export function acceptsSamplePhoto({ lead, messageType, nowMs = Date.now() }) {
    const sample = lead?.designSample
    if (messageType !== 'image' || !['offered', 'received'].includes(sample?.status)) return false
    const offeredAt = Number(sample.offeredAt)
    return offeredAt > 0 && nowMs - offeredAt <= OFFER_WINDOW_MS
}
