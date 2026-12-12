// Who is on the bar/bat mitzvah track (12.12.2026). The words and prices are in mitzvah.js; this
// part reads no catalog, so the follow-up writers can ask it cheaply.
//
// Decided once, from the first message a new lead writes (and the ad it came from), and kept on the lead (`lead.offer`). A
// lead who already heard 690 or got the free link must never later be told 990.

import { mitzvahKind } from './designSamplesCore'
import { eventTypeOf } from './eventType'

export const MITZVAH_OFFER = 'mitzvah_990'
const OTHER_EVENTS = new Set(['birthday', 'wedding', 'brit'])
// "בר/בת מצווה" names both, though only the second word touches «מצווה».
const BAR_AND_BAT = /בר\s*(?:\/|ו-?|או)\s*בת/
// An ad that also sells to other events says nothing about who tapped it.
const NAMES_ANOTHER_EVENT = /חתונ|חופה|ברית|יום\s*הולדת|יומולדת|wedding|birthday/i

// The child a first message is about: the lead's own words, else the headline of the ad they tapped
// (Make sends it). A lead who deletes the prepared message must not be offered the free book first
// and told 990 later.
export function firstMessageKind(text, adHeadline = '') {
    const own = mitzvahKind([text])
    if (own || OTHER_EVENTS.has(eventTypeOf(text))) return own
    const headline = String(adHeadline || '')
    if (NAMES_ANOTHER_EVENT.test(headline)) return null
    return mitzvahKind([headline.replace(BAR_AND_BAT, 'בר מצווה ובת')])
}

export function offerForNewLead({ lead, text, adHeadline }) {
    if (lead?.isNew !== true || lead?.hasPriorConversation === true) return null
    return firstMessageKind(text, adHeadline) ? MITZVAH_OFFER : null
}

export function isMitzvahLead(lead, incomingText = '') {
    if (lead?.offer !== MITZVAH_OFFER) return false
    return !OTHER_EVENTS.has(eventTypeOf(incomingText) || lead.eventType)
}
