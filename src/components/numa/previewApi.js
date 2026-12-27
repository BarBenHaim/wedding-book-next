// A pretend server for /numa/preview: the real screens, sample blessings, and nothing leaves the browser.
// Kept in sessionStorage so that a blessing sent on the guest screen shows in the book.

import { numaCover } from '@/lib/numa'

const KEY = 'numa_preview'
const SAMPLE = [
    ['סבתא רחל', 'תמשיך לצחוק ככה, בכל גיל. אני הכי גאה בך בעולם.', 'g7'],
    ['אבא', 'ראיתי אותך עולה לתורה והבנתי כמה גדלת. אוהב אותך עד השמיים.', 'g2'],
    ['עומר ויונתן', 'אח שלנו! שתמיד יהיה לך כוח ללכת עם הלב. מחכים למסיבה הבאה.', 'g1'],
    ['סבתא חנה', 'שתהיה בריא ומאושר, ושתמיד תזכור מאיפה באת.', 'g3'],
    ['דודה מיכל', 'הילד הכי מתוק במשפחה כבר לא ילד. מזל טוב, חמוד שלנו.', 'g4'],
    ['סבא משה', 'ילד טוב ירושלים. שתלך בדרך של אבא, בלב שלם.', 'g6'],
    ['נדב, בן הדוד', 'הכי כיף לשחק איתך. מזל טוב!', 'g5'],
    ['המורה דנה', 'היה כבוד ללמד אותך. תמשיך לשאול שאלות.'],
    ['משפחת לוי', 'מזל טוב! שתמיד תהיה מוקף באנשים שאוהבים אותך.'],
]
const fresh = () => ({
    out: [],
    entries: SAMPLE.map(([name, text, photo], i) => ({ id: `s${i}`, name, text, imageUrl: photo ? `/numa/img/${photo}.jpg` : null })),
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
        title: 'איתי',
        cover: numaCover({}, 'sky', 'איתי'),
        guestPath: '/numa/preview/guest',
        minPrint: 10,
        listPrice: 990,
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
