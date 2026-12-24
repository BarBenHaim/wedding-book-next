// What the personal area reads off an event, kept out of the page so it can be tested.

// A blessing the system wrote for the owner at opening (older events carry one) is not a guest's blessing:
// it is not counted and not listed among the latest.
export const realEntries = entries => (Array.isArray(entries) ? entries : []).filter(e => !e?.seeded)

// "Send the link to the guests" is done by a real share (the server keeps the first stamp, see
// api/log-event) or by blessings that other people wrote. An entry carries no author, so two or more
// stand for "someone besides the owner wrote": the owner's own test blessing is one.
export const shareDone = (wedding, entries) => Boolean(wedding?.linkSharedAt) || realEntries(entries).length >= 2

// One step for the design and the cover: a cover chosen on /start, or one made from a photo, completes it.
export const designDone = (wedding, face) => Boolean(face) || Boolean(wedding?.coverDesign?.coverAuto)
