import { describe, expect, it, vi } from 'vitest'
import { nudgeTexts } from '@/lib/salesAgent/leadNudgeCore'

vi.mock('server-only', () => ({}))

const LINK = 'https://weddingtales.co.il/album/#price'

describe('the automatic reminders say the 690 offer', () => {
    it.each(['priced', 'open'])('the «%s» reminder gives the price and the album page', variant => {
        const text = nudgeTexts({ eventType: 'bar_mitzvah' })[variant]
        for (const words of ['190 ₪', '500 ₪', '690 ₪', '30×30', 'אינם מוחזרים', LINK]) expect(text).toContain(words)
    })
})
