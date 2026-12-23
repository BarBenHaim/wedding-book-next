// No-send days for proactive messages, derived from the Hebrew calendar.
// The expected dates below were checked against the published 5787 / 5788 calendars.
import { describe, expect, it } from 'vitest'
import { isHoliday } from '@/lib/salesAgent/israelHolidays'

const at = iso => Date.parse(iso)

describe('isHoliday', () => {
    it.each([
        ['Rosh Hashana 5787, day one', '2026-09-12T11:00:00+03:00'],
        ['Rosh Hashana 5787, day two', '2026-09-13T11:00:00+03:00'],
        ['Yom Kippur 5787', '2026-09-21T11:00:00+03:00'],
        ['Sukkot 5787, first day', '2026-09-26T11:00:00+03:00'],
        ['Shemini Atzeret / Simchat Torah 5787', '2026-10-03T11:00:00+03:00'],
        ['Pesach 5787, first day', '2027-04-22T11:00:00+03:00'],
        ['Pesach 5787, seventh day', '2027-04-28T11:00:00+03:00'],
        ['Shavuot 5787', '2027-06-11T11:00:00+03:00'],
        ['Rosh Hashana 5788, day one', '2027-10-02T11:00:00+03:00'],
        ['Yom Kippur 5788', '2027-10-11T11:00:00+03:00'],
    ])('is true on %s', (_name, iso) => {
        expect(isHoliday(at(iso))).toBe(true)
    })

    it('is false on an ordinary weekday and on the days around a holiday', () => {
        expect(isHoliday(at('2026-12-15T11:00:00+02:00'))).toBe(false)
        // The morning of Yom Kippur eve and the day after Yom Kippur.
        expect(isHoliday(at('2026-09-20T11:00:00+03:00'))).toBe(false)
        expect(isHoliday(at('2026-09-22T11:00:00+03:00'))).toBe(false)
        // Hol HaMoed Pesach is an ordinary working day for a message.
        expect(isHoliday(at('2027-04-25T11:00:00+03:00'))).toBe(false)
    })

    it('treats the afternoon of the evening before as a holiday, but not the morning', () => {
        // 20 Sep 2026 is the eve of Yom Kippur; 21 Apr 2027 the eve of Pesach.
        expect(isHoliday(at('2026-09-20T14:30:00+03:00'))).toBe(true)
        expect(isHoliday(at('2026-09-20T13:30:00+03:00'))).toBe(false)
        expect(isHoliday(at('2027-04-21T16:00:00+03:00'))).toBe(true)
        expect(isHoliday(at('2027-04-21T10:00:00+03:00'))).toBe(false)
    })

    it('reads the Israel date, not the UTC date', () => {
        // 22:30 UTC on 20 Sep is already 01:30 on 21 Sep (Yom Kippur) in Israel.
        expect(isHoliday(at('2026-09-20T22:30:00Z'))).toBe(true)
        // 21:30 UTC on 21 Sep is already 00:30 on 22 Sep in Israel.
        expect(isHoliday(at('2026-09-21T21:30:00Z'))).toBe(false)
    })

    it('says no for a value that is not a time', () => {
        expect(isHoliday(NaN)).toBe(false)
        expect(isHoliday(undefined)).toBe(false)
    })
})
