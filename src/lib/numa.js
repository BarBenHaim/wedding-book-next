// The Numa screens (the approved design of 27.12.2026): the landing page /numa, opening a book at /numa/open, the
// guest's page and the owner's book. Pure: the pages, the server and the tests read the same numbers.
// A book opened this way carries `screens: 'numa'`; every other book keeps the screens it has.

import { wearCover } from './coverLooks'

export const SCREENS = 'numa'
export const isNumaBook = wedding => wedding?.screens === SCREENS

export const NAME_MAX = 18
export const BLESSING_MAX = 400

export const EVENTS = Object.freeze([
    { id: 'bar_mitzvah', label: 'בר מצווה' },
    { id: 'bat_mitzvah', label: 'בת מצווה' },
    { id: 'wedding', label: 'חתונה' },
    { id: 'birthday', label: 'יום הולדת' },
])
export const eventLabel = id => EVENTS.find(e => e.id === id)?.label || ''

/** The three covers. The picture is a flat colour; the name is live text on it. */
export const COVERS = Object.freeze({
    sky: { label: 'שמיים', base: '#2F79D0', ink: '#ffffff' },
    cream: { label: 'שמנת', base: '#F3E6CC', ink: '#2343A8' },
    night: { label: 'לילה', base: '#14214F', ink: '#E9C77E' },
})
export const coverId = id => (Object.hasOwn(COVERS, id) ? id : 'sky')

/** The design of a new book with this cover, over whatever it had. */
export const numaCover = (design, id, name) => wearCover(design || {}, {
    coverTitle: name,
    coverNameStyle: 'bold',
    coverTextPosition: 'name',
    coverTextY: 24,
    coverTextColor: COVERS[coverId(id)].ink,
    coverNameMax: 34,
    coverNameRoom: 88,
    coverTexture: `/numa/covers/${coverId(id)}.jpg`,
})

/** Which of the three a saved cover wears, or null once the owner chose another cover. */
export const wornCover = design => Object.keys(COVERS).find(id => design?.coverTexture === `/numa/covers/${id}.jpg`) || null

// the size of the name on a cover, in shares of the cover's width, as the prototype sets it
export const nameFit = name => (name.length > 7 ? '18cqw' : name.length > 5 ? '24cqw' : name.length > 3 ? '29cqw' : '34cqw')

/** The WhatsApp message the owner sends the guests. */
export const guestInvite = ({ name, eventType, link }) =>
    `היי! אנחנו אוספים ברכות ל${name} לספר מודפס לכבוד ה${eventLabel(eventType)}. נשמח שתכתבו כמה מילים ותעלו תמונה, לוקח דקה: ${link}`

/** An Israeli mobile number as 972XXXXXXXXX, or null. */
export function mobileNumber(raw) {
    const digits = String(raw || '').replace(/\D/g, '').replace(/^00/, '').replace(/^972/, '').replace(/^0/, '')
    return /^5\d{8}$/.test(digits) ? `972${digits}` : null
}

/** A chat with the person's own number, holding the link to their book: how they keep it. */
export const keepLink = (phone, name, link) =>
    `https://wa.me/${phone}?text=${encodeURIComponent(`הקישור האישי לספר של ${name} (לא לשלוח לאורחים):\n${link}`)}`
