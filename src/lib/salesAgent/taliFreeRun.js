// Opens the book a turn asked for (taliFree.js) and writes the words with its links.
import { manageLinkOrNone } from '@/lib/server/manageLinkOrNone'
import { openLeadBook } from '@/lib/server/openLeadBook'

const site = () => (process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il').replace(/\/$/, '')

// Two bubbles, so that forwarding the invitation never carries the manage link with it: the cover
// with the guests' link under it is made to be passed on, the words are the owner's alone.
export const invitation = ({ name, slug }) => `נשמח שתכתבו ברכה ותוסיפו תמונה לספר של ${name} 💛\n${site()}/w/${slug}`
export const openedMessage = ({ name, manage }) => [
    `הספר של ${name} פתוח 🎉 בחינם.`,
    'ההודעה עם הכריכה היא לאורחים: להעביר אותה כמו שהיא.',
    manage ? `הניהול של הספר, רק בשבילכם (את ההודעה הזו לא להעביר):\n${manage}` : null,
].filter(Boolean).join('\n\n')

export async function openForLead(turn, phone, { open = openLeadBook, link = manageLinkOrNone } = {}) {
    const toPerson = reason => ({
        ...turn,
        open: null,
        // The book did not open; the cover with their name still goes, as it was promised.
        photo: { name: turn.open.name, eventType: turn.open.eventType },
        message: 'אני פותחת את הספר יחד עם בר מהצוות, ונשלח לכם כאן את הקישור בהקדם 🤍',
        stage: 'handoff',
        handoff: true,
        handoffReason: reason,
        teamNote: reason,
    })
    let book = null
    try {
        book = await open(phone, turn.open)
    } catch (error) {
        console.warn('[tali] free book not opened', error?.code || 'UNKNOWN')
    }
    if (!book) return toPerson('טלי: לפתוח ספר ביד, הפתיחה האוטומטית לא הצליחה')
    const manage = await link(book.weddingId, 'bot', { byPhone: true })
    return {
        ...turn,
        open: null,
        message: openedMessage({ name: turn.open.name, manage }),
        photo: { name: turn.open.name, eventType: turn.open.eventType, caption: invitation({ name: turn.open.name, slug: book.slug }) },
        teamNote: manage ? null : 'טלי: נפתח ספר בלי קישור ניהול, לשלוח ביד',
        tali: { ...turn.tali, bookId: book.weddingId, priceLocked: book.priceLocked },
    }
}
