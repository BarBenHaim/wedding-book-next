// Opens the book a turn asked for (taliFree.js) and writes the words with its links.
import { manageLinkOrNone } from '@/lib/server/manageLinkOrNone'
import { openLeadBook } from '@/lib/server/openLeadBook'

const site = () => (process.env.NEXT_PUBLIC_BASE_URL || 'https://app.weddingtales.co.il').replace(/\/$/, '')

export const openedMessage = ({ name, slug, manage }) => [
    `הספר של ${name} פתוח 🎉 בחינם.`,
    `הקישור לאורחים:\n${site()}/w/${slug}`,
    `לשליחה לאורחים בלחיצה אחת, עם הודעה מוכנה:\n${site()}/w/${slug}/share`,
    manage ? `הניהול של הספר, רק בשבילכם (לא להעביר הלאה):\n${manage}` : null,
].filter(Boolean).join('\n\n')

export async function openForLead(turn, phone, { open = openLeadBook, link = manageLinkOrNone } = {}) {
    const toPerson = reason => ({
        ...turn,
        open: null,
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
    const manage = await link(book.weddingId, 'bot')
    return {
        ...turn,
        open: null,
        message: openedMessage({ name: turn.open.name, slug: book.slug, manage }),
        teamNote: manage ? null : 'טלי: נפתח ספר בלי קישור ניהול, לשלוח ביד',
        tali: { ...turn.tali, bookId: book.weddingId, priceLocked: book.priceLocked },
    }
}
