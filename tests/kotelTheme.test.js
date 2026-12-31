// Bar picked "Kotel stones" (round5 no. 3) as a blessing book design, 31.12.2026.
import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { themeById, themeForEvent, themeValues, keepLastWords } from '@/lib/pageThemes'
import { applyPresetClean } from '@/lib/bookDesignSchema'

describe('the Jerusalem Kotel page theme', () => {
    const t = themeById('jerusalem-kotel')
    it('exists with its two pictures, offered without replacing the occasion default', () => {
        expect(existsSync(`public${t.files.photoOverlay}`)).toBe(true)
        expect(existsSync(`public${t.files.blessingPage}`)).toBe(true)
        expect(themeForEvent('bar_mitzvah').id).toBe('t1-jerusalem')
    })
    it('keeps the text above the wall and has no themed cover of its own', () => {
        expect(t.textArea.y1).toBeLessThanOrEqual(63)
        expect(applyPresetClean(themeValues(t.id)).coverTheme).toBe(null)
    })
    it('signs under the blessing, in gold, after a short gold rule', () => {
        const d = applyPresetClean(themeValues(t.id))
        expect(d).toMatchObject({ nameBelow: true, nameRuleColor: '#AA8032', nameColor: '#AA8032', fontColor: '#1E2C58', fontWeight: 500, nameFontWeight: 700, keepLastWords: true })
        expect(d.nameFontKey).toBe('davidLibre')
    })
    it('changes nothing for the other designs', () => {
        const d = applyPresetClean(themeValues('t1-jerusalem'))
        expect(d).toMatchObject({ nameBelow: false, nameRuleColor: null, keepLastWords: false })
    })
    it('never leaves one word alone on the last line of a paragraph', () => {
        expect(keepLastWords('מזל טוב לכם\nאוהבים אתכם מאוד')).toBe('מזל טוב\u00A0לכם\nאוהבים אתכם\u00A0מאוד')
        expect(keepLastWords('מזל')).toBe('מזל')
    })
})
