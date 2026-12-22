// Whether the bot is switched on, read the one way every caller reads it: the settings are checked against the
// media library that exists now. Without the library's keys an opening that names an uploaded image throws
// INVALID_OPENING_MEDIA (25.11: the bot fell back to its defaults), so a bare readSalesSettings() must never
// be used just for this switch. Used by the release and by the customers screen, so the two cannot diverge.
// Server only. Throws when the settings cannot be read: the caller decides what an unread switch means.

import { MEDIA } from './catalog'
import { listMedia } from './leads'
import { mergeMedia } from './mediaLibrary'
import { readSalesSettings } from './settingsStore'

export async function readBotEnabled() {
    const registeredMediaKeys = Object.keys(mergeMedia(MEDIA, await listMedia()))
    return (await readSalesSettings({ registeredMediaKeys })).enabled === true
}
