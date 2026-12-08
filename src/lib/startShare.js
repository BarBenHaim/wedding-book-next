// The message a new book's owner sends to the people who will write in it. Shown on the done
// screen of /start exactly as it will be sent.

export function inviteLine(title) {
    // a Hebrew "to" in front of a Latin name needs its hyphen
    const to = /^[A-Za-z0-9]/.test(title) ? 'ל-' : 'ל'
    return `מכינים ספר ברכות ${to}${title}. כותבים ברכה, מוסיפים תמונה, דקה אחת 💛`
}

export function inviteHref(title, link) {
    return `https://wa.me/?text=${encodeURIComponent(`${inviteLine(title)}\n${link || ''}`)}`
}
