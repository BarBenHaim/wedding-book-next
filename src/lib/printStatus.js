// Where a printed book stands for the customer, and what to tell them about it.
// Pure: the print-orders screen and its server both use it, and the tests run it as is.
//
// The stage is kept as three marks on the event (printOrderedAt, shippedAt, deliveredAt),
// the same ones the customer board writes, so a stage set here shows there and back.
// A message here is a draft the owner reads and sends himself: nothing is sent from code,
// and it carries no price, no date and no promise of how many days anything takes.

export const STAGES = [
    { id: 'none', label: 'טרם הוכן להדפסה' },
    { id: 'ordered', label: 'הוזמן להדפסה' },
    { id: 'shipped', label: 'נשלח ללקוח' },
    { id: 'delivered', label: 'הגיע ללקוח' },
]

export const isStage = value => STAGES.some(stage => stage.id === value)

// The furthest mark wins, whatever order they were written in.
export function stageOfBook(book) {
    if (book?.deliveredAt) return 'delivered'
    if (book?.shippedAt) return 'shipped'
    if (book?.printOrderedAt) return 'ordered'
    return 'none'
}

// The marks a stage leaves on the event: everything up to it, nothing after it.
// null for a stage that does not exist.
export function stageFlags(stage) {
    const at = STAGES.findIndex(item => item.id === stage)
    if (at < 0) return null
    return { printOrderedAt: at >= 1, shippedAt: at >= 2, deliveredAt: at >= 3 }
}

// A chat with the customer, the text already typed in. Only an Israeli mobile in the
// international form the server gives (972 5x xxx xxxx) gets a link.
export function whatsappUrl(phone, text) {
    if (!/^9725\d{8}$/.test(String(phone || ''))) return ''
    return `https://wa.me/${phone}?text=${encodeURIComponent(String(text ?? ''))}`
}

const STAGE_LINE = {
    gathering: 'הספר עדיין בשלב איסוף הברכות. כשיגיע הזמן להכין אותו להדפסה נעדכן אתכם.',
    ready: 'הספר מוכן להדפסה, ואנחנו מתכוננים להזמין אותו. נעדכן אתכם כשהוא יוצא.',
    ordered: 'הספר הוזמן להדפסה 🖨️ נעדכן אתכם כשהוא יוצא אליכם.',
    shipped: 'הספר יצא אליכם והוא בדרך 📦',
    delivered: 'הספר אמור להיות כבר אצלכם. מקווים שאתם נהנים ממנו 💛',
}

function blessingsPhrase(count) {
    if (!Number.isInteger(count) || count < 0) return ''
    if (count === 0) return 'עדיין אין ברכות'
    if (count === 1) return 'יש כרגע ברכה אחת'
    return `יש כרגע ${count} ברכות`
}

// The message the owner can send about one book: whose it is, how many blessings it holds,
// what it looks like, and where it stands. `viewUrl` is the book's own view link (leave it
// out when the book has none). `filesReady` is for a book not yet ordered.
export function statusMessage({ name, event, blessings, viewUrl, stage, filesReady } = {}) {
    const first = String(name || '').trim()
    const phrase = blessingsPhrase(blessings)
    const url = String(viewUrl || '').trim()
    const middle = `בספר הברכות של ${String(event || '').trim() || 'האירוע שלכם'}${phrase ? ` ${phrase}` : ''}${url ? '. כך הוא נראה:' : '.'}`
    const line = stage === 'none' || !STAGE_LINE[stage] ? (filesReady ? STAGE_LINE.ready : STAGE_LINE.gathering) : STAGE_LINE[stage]
    return [`היי${first ? ` ${first}` : ''} 🙂`, middle, ...(url ? [url] : []), '', line].join('\n')
}
