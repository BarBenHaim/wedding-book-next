// Days on which a proactive sales message does not go out.
//
// PROVISIONAL: the owner confirms this list. Nothing here is typed from memory:
// the days are read from the Hebrew calendar that ships with Node's Intl, as
// Israel local dates, so every year works without anyone updating a table.
//
// Chosen as no-send: Rosh Hashana (two days), Yom Kippur, Sukkot (first day),
// Shemini Atzeret / Simchat Torah, Pesach (first and seventh day) and Shavuot.
// Israel keeps one day for each. The afternoon before each of them, from 14:00,
// is also quiet, the same cut-off as Friday. Hol HaMoed is an ordinary day.
// Yom HaAtzmaut is left out on purpose: the date moves when 5 Iyar meets
// Shabbat, and it is not a day people ignore a message.

const TIME_ZONE = 'Asia/Jerusalem'
const DAY_MS = 24 * 3600 * 1000
const EVE_FROM_HOUR = 14

// Month names are the ones Intl gives for the 'en' locale; days are the day of the month.
const HOLIDAYS = {
    Tishri: new Set([1, 2, 10, 15, 22]),
    Nisan: new Set([15, 21]),
    Sivan: new Set([6]),
}

const PARTS = new Intl.DateTimeFormat('en-u-ca-hebrew', {
    timeZone: TIME_ZONE,
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    hourCycle: 'h23',
})

function hebrewDay(ms) {
    const parts = Object.fromEntries(PARTS.formatToParts(new Date(ms)).map(part => [part.type, part.value]))
    return { month: parts.month, day: Number(parts.day), hour: Number(parts.hour) }
}

const isHolidayDate = ({ month, day }) => HOLIDAYS[month]?.has(day) === true

export function isHoliday(ms) {
    if (!Number.isFinite(ms)) return false
    const today = hebrewDay(ms)
    if (isHolidayDate(today)) return true
    // From the afternoon before, the day has already begun for most people.
    return today.hour >= EVE_FROM_HOUR && isHolidayDate(hebrewDay(ms + DAY_MS))
}
