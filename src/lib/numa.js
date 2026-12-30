// The Numa screens (the approved design of 27.12.2026): the landing page /numa, opening a book at /numa/open, the
// guest's page and the owner's book. Pure: the pages, the server and the tests read the same numbers.
// A book opened this way carries `screens: 'numa'`; every other book keeps the screens it has.

import { lookCover, plainArt, wearCover } from './coverLooks'

export const SCREENS = 'numa'
export const isNumaBook = wedding => wedding?.screens === SCREENS

export const NAME_MAX = 18
import { BLESSING_MAX_CHARS } from '@/lib/blessingLimit'
export const BLESSING_MAX = BLESSING_MAX_CHARS

export const EVENTS = Object.freeze([
    { id: 'bar_mitzvah', label: 'בר מצווה' },
    { id: 'bat_mitzvah', label: 'בת מצווה' },
    { id: 'wedding', label: 'חתונה' },
    { id: 'birthday', label: 'יום הולדת' },
])
export const eventLabel = id => EVENTS.find(e => e.id === id)?.label || ''

/**
 * The covers offered when a book is opened here: looks the product already draws from a name alone
 * (lib/coverLooks: the house paintings, and the gold frame in a colour). A photo is added later, in the
 * cover window of the book's own screen.
 */
export const COVERS = Object.freeze({
    jerusalem: { label: 'ירושלים', look: 'jerusalem', tone: 'night' },
    kotel: { label: 'הכותל', look: 'kotel', tone: 'night' },
    'gold-night': { label: 'זהב על כחול', look: 'gold', tone: 'night' },
    bloom: { label: 'פריחה', look: 'bloom', tone: 'blush' },
    olive: { label: 'עלי זית', look: 'olive', tone: 'cream' },
    'gold-blush': { label: 'זהב על ורוד', look: 'gold', tone: 'blush' },
    sea: { label: 'שקיעה', look: 'sea', tone: 'emerald' },
    'gold-emerald': { label: 'זהב על ירוק', look: 'gold', tone: 'emerald' },
    balloons: { label: 'בלונים', look: 'balloons', tone: 'clay' },
    'gold-clay': { label: 'זהב על חמרה', look: 'gold', tone: 'clay' },
})

const BY_EVENT = Object.freeze({
    bar_mitzvah: ['jerusalem', 'kotel', 'gold-night'],
    bat_mitzvah: ['bloom', 'olive', 'gold-blush'],
    wedding: ['sea', 'olive', 'gold-emerald'],
    birthday: ['balloons', 'bloom', 'gold-clay'],
})
export const coversFor = eventType => BY_EVENT[eventType] || BY_EVENT.bar_mitzvah
export const coverId = id => (Object.hasOwn(COVERS, id) ? id : 'gold-night')

/** The design of a new book with this cover, over whatever it had. */
export const numaCover = (design, id, name) => {
    const { look, tone } = COVERS[coverId(id)]
    return wearCover(design || {}, lookCover({ look, tone, name, art: plainArt(look, tone), withPhoto: false }))
}

/** Which of them a saved cover wears, or null once the owner chose another cover. */
export const wornCover = design => Object.keys(COVERS)
    .find(id => design?.coverTexture === plainArt(COVERS[id].look, COVERS[id].tone)) || null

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
