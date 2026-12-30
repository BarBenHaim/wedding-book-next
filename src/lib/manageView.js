// Small rules of the owner's screens (/manage/[token]), kept pure so they are testable.

// Hebrew with or without its points and with any spacing matches the same words.
const fold = s => String(s || '').normalize('NFKD').replace(/[\u0591-\u05C7]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Whether a blessing answers the owner's search, by the guest's name or a word of the blessing. */
export function matchesSearch(entry, query) {
    const q = fold(query)
    if (!q) return true
    return fold(entry?.name).includes(q) || fold(entry?.text).includes(q)
}

/** The one line on the home of the link: how many blessings are in the book. */
export function countLine(n) {
    if (!n) return 'עוד אין ברכות'
    return n === 1 ? 'ברכה אחת בספר' : `${n} ברכות בספר`
}
