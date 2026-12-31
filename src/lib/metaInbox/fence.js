// src/lib/metaInbox/fence.js
//
// Nothing the model writes reaches a person until it passes here. Same idea as Tali's fenceReply
// (salesAgent/taliModel.js), with the 30.12 offer allowed: the only sums are 190, 500 and 690, and
// the only links are the album checkout and the sample book. Anything else and the answer is the team's.

import { DEMO } from '../salesAgent/catalog'
import { ALBUM_PAGE, SITE_TEXT, checkoutLink } from './playbook'

const BLOCKED = [
    /חינם|(?:ללא|בלי)\s+(?:עלות|תשלום)|הנח(?:ה|ות)|מבצע|קופון|זיכוי|החזר\s+כספי/,
    /(?:אני|כאן|שמי|קוראים\s+לי)\s+בר(?![א-ת])(?!\s*מצו)/,
    /(?<![א-ת])אני\s+(?:בן|בת)\s*אדם/,
    /(?<![א-ת])(?:שלחתי|רשמתי|עדכנתי|קבעתי|ביטלתי|הזמנתי|תיקנתי|בדקתי)(?![א-ת])/,
    /(?<![א-ת])ו?(?:אבדוק|נבדוק|אברר|נברר|אעביר|נעביר|אחזור|נחזור|אעדכן|נעדכן|אכין|נכין|אעצב|נעצב)(?![א-ת])/,
    /צוות|נציג|(?<![א-ת])[לומש]?בר(?![א-ת])(?!\s*(?:[/ו]?\s*בת\s*)?מצו)/,
    /QR|קיו\s*אר|לסרוק|סורקים/i,
    /22\s*[x×]\s*22/i,
    /\d{2}\s*[x×]\s*\d{2}/i, // no book size at all for now (owner, 31.12)
    /ס["״]מ/,
    /@/,
]

// Small numbers are days, dates and sizes; a price is three digits or more.
const ALLOWED_SUMS = new Set(['190', '500', '690', '1500'])

function sumsOk(text) {
    const numbers = text.match(/\d[\d,]*/g) || []
    return numbers.every(n => {
        const v = n.replace(/,/g, '')
        return v.length < 3 || ALLOWED_SUMS.has(v) || /^20\d\d$/.test(v)
    })
}

function linksOk(text) {
    const allowed = [checkoutLink(), ALBUM_PAGE, DEMO.link]
    let rest = text
    for (const link of allowed.sort((a, b) => b.length - a.length)) rest = rest.split(link).join('')
    return !/https?:|www\.|\.co\.il|\.com|wa\.me/i.test(rest)
}

/** One piece of text to a person: the text, or null when it must not go out. */
export function fenceText(raw, { maxChars = 500, links = true, siteText = false, noPrice = false } = {}) {
    const text = typeof raw === 'string' ? raw.trim() : ''
    if (!text || text.length > maxChars) return null
    // A public comment may name the album page as plain text and nothing else.
    const bare = siteText ? text.split(SITE_TEXT).join('') : text
    if (!links && /https?:|www\.|\.co\.il|\.com/i.test(bare)) return null
    if (noPrice && /₪|שקל|ש["״]ח|מחיר(?:ו|ה)?\s+(?:הוא|של)|(?<!\d)(?:190|500|690)(?!\d)/.test(bare)) return null
    // Sums and links are read on the text with links removed, so a number inside a link is not a price.
    if (links && !linksOk(text)) return null
    const withoutLinks = text.replace(/https?:\/\/\S+/g, '')
    if (!sumsOk(withoutLinks)) return null
    if (/₪|שקל|ש["״]ח/.test(withoutLinks) && !/(?:190|500|690)/.test(withoutLinks)) return null
    return BLOCKED.some(pattern => pattern.test(withoutLinks)) ? null : text
}

function parse(raw) {
    const s = String(raw || '')
    try {
        return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1))
    } catch {
        return null
    }
}

/**
 * The model's answer, checked. Returns
 *   { reply } for a DM, { publicReply, privateReply } for a comment, or { team: true, why }.
 */
export function fenceMetaAnswer(raw, kind) {
    const parsed = parse(raw)
    if (!parsed) return { team: true, why: 'unreadable_model_answer' }
    if (parsed.team) return { team: true, why: String(parsed.why || 'model_handoff').slice(0, 120) }
    if (kind === 'comment') {
        const publicReply = fenceText(parsed.public, { maxChars: 220, links: false, siteText: true, noPrice: true })
        if (!publicReply) return { team: true, why: 'public_reply_blocked' }
        const privateReply = fenceText(parsed.private, { maxChars: 500 })
        return { publicReply, privateReply }
    }
    const reply = fenceText(parsed.reply, { maxChars: 500 })
    return reply ? { reply } : { team: true, why: 'reply_blocked' }
}
