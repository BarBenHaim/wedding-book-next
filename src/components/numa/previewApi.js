// A pretend server for /numa/preview: the real screens, sample blessings, and nothing leaves the browser.
// Kept in sessionStorage so that a blessing sent on the guest screen shows in the book.

import { numaCover } from '@/lib/numa'

const KEY = 'numa_preview'
// Noam is made up, and so are the people in the pictures.
const SAMPLE = [
    ['אמא ואבא', 'בן שלנו, היום הזה כולו שלך. עבדת קשה, התרגשת ועמדת שם כמו גדול. אנחנו גאים בך יותר ממה שמילים יכולות להגיד. אוהבים אינסוף.', 'p2'],
    ['סבתא רחל', 'נועם שלי, לראות אותך עולה לתורה זה הרגע שחיכיתי לו מהיום שנולדת. תמשיך לגדול בריא ושמח, ותישאר תמיד הילד המתוק שלי. אוהבת עד השמיים.', 'p1'],
    ['סבא יוסף', 'נכדי היקר, ראיתי אותך קורא בתורה ולא הצלחתי לעצור את הדמעות. אתה ממשיך שרשרת ארוכה של דורות. מזל טוב, סבא.', 'p5'],
    ['שירה, אחות גדולה', 'אח קטן שלי, שכבר לא כל כך קטן. היום בכיתי מרוב גאווה. אתה הילד הכי טוב שיש ואני הכי ברת מזל.', 'p6'],
    ['איתי, החבר הכי טוב', 'אחי, מהגן ועד היום. מזל טוב, ושנמשיך להוציא לשון בכל תמונה.', 'p7'],
    ['הקבוצה', 'קפטן, בלעדיך אין לנו קישור. מזל טוב מכל ההרכב!', 'p4'],
    ['החברים מהכיתה', 'הרמנו אותך על הכיסא ולא הפסקת לצחוק. איזה ערב!', 'p3'],
    ['המורה דנה', 'היה כבוד ללמד אותך. תמשיך לשאול שאלות.'],
    ['משפחת לוי', 'מזל טוב! שתמיד תהיה מוקף באנשים שאוהבים אותך.'],
]
const fresh = () => ({
    out: [],
    entries: SAMPLE.map(([name, text, photo], i) => ({ id: `s${i}`, name, text, imageUrl: photo ? `/numa/noam/${photo}.jpg` : null })),
})
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || fresh() } catch { return fresh() } }
const write = state => { try { sessionStorage.setItem(KEY, JSON.stringify(state)) } catch {} }
const done = async more => ({ ok: true, status: 200, ...more })

// the same pretend book, asked the way the blessings page asks
export async function previewRequest(_, payload) {
    const s = read()
    const answer = more => ({ ok: true, status: 200, json: async () => ({ ok: true, ...more }) })
    if (!payload) return answer({ wedding: { id: 'preview', screens: 'numa', eventType: 'bar_mitzvah' }, entries: s.entries, removed: [...s.out].reverse() })
    const { action, entryId } = payload
    const api = previewApi()
    if (action === 'delete') await api.hide(null, entryId)
    if (action === 'undoDelete') await api.unhide(null, entryId)
    if (action === 'edit') write({ ...s, entries: s.entries.map(e => (e.id === entryId ? { ...e, name: payload.name, text: payload.text } : e)) })
    if (action === 'order') write({ ...s, entries: payload.order.map(id => s.entries.find(e => e.id === id)).filter(Boolean) })
    return answer({})
}

export const previewApi = price => ({
    openBook: () => done({ weddingId: 'preview', guestPath: '/numa/preview/guest', managePath: '/numa/preview/book' }),
    keepPhone: () => done(),
    home: () => done({
        wedding: { id: 'preview', eventType: 'bar_mitzvah' },
        title: 'נועם',
        cover: numaCover({}, 'jerusalem', 'נועם'),
        guestPath: '/numa/preview/guest',
        minPrint: 10,
        print: read().entries.length >= 10 ? { price, url: '#payment' } : null,
    }),
    entries: () => done({ entries: read().entries }),
    hide: (_, id) => {
        const s = read()
        write({ entries: s.entries.filter(e => e.id !== id), out: [...s.out, ...s.entries.filter(e => e.id === id)] })
        return done()
    },
    unhide: (_, id) => {
        const s = read()
        write({ entries: [...s.entries, ...s.out.filter(e => e.id === id)], out: s.out.filter(e => e.id !== id) })
        return done()
    },
    stamp: () => {},
    async sendBlessing(_, { name, text }) {
        const s = read()
        write({ ...s, entries: [...s.entries, { id: `n${s.entries.length}${s.out.length}`, name: name || 'אורח', text, imageUrl: null }] })
        return 'saved'
    },
    async flush() {},
})
