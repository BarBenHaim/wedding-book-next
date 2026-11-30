// The public sample book that WhatsApp leads flip through (/demo).
// Leads also try the blessing page of the same event, so without this filter
// the next lead would read the previous lead's name, words and photo.
// A visitor sees the sample blessings, plus the ones sent from their own phone.
// This tidies what the book shows; it is not access control.

export const SAMPLE_ENTRY_PREFIX = 'demo-entry-'

export function visibleBookEntries(wedding, entries, ownIds = []) {
    if (wedding?.isDemo !== true) return entries
    const own = new Set(ownIds)
    return entries.filter(entry => String(entry.id).startsWith(SAMPLE_ENTRY_PREFIX) || own.has(entry.id))
}
