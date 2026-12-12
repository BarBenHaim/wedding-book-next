// Who is on the bar/bat mitzvah track (12.12.2026). The words and prices are in mitzvah.js; this
// part reads no catalog, so the follow-up writers can ask it cheaply.
//
// Decided once, from the first message a new lead writes, and kept on the lead (`lead.offer`). A
// lead who already heard 690 or got the free link must never later be told 990.

import { mitzvahKind } from './designSamplesCore'
import { eventTypeOf } from './eventType'

export const MITZVAH_OFFER = 'mitzvah_990'
const OTHER_EVENTS = new Set(['birthday', 'wedding', 'brit'])

export function offerForNewLead({ lead, text }) {
    if (lead?.isNew !== true || lead?.hasPriorConversation === true) return null
    return mitzvahKind([text]) ? MITZVAH_OFFER : null
}

export function isMitzvahLead(lead, incomingText = '') {
    if (lead?.offer !== MITZVAH_OFFER) return false
    return !OTHER_EVENTS.has(eventTypeOf(incomingText) || lead.eventType)
}
