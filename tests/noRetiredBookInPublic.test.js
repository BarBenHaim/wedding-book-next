import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MEDIA } from '@/lib/salesAgent/catalog'
import { PHOTOS } from '@/lib/social/contentPlan'

// 7.12.2026, the owner: one customer's birthday book is no longer to be shown
// to anybody. Its files stay in public/ (links already sent keep working);
// what must not come back is anything that shows them or names him.
const RETIRED = /portfolio\/birthday|ג׳רי|ג'רי|jerry/i
const source = path => readFileSync(join(process.cwd(), path), 'utf8')

describe('the retired birthday book is shown nowhere', () => {
    it('is not among the pictures the bot sends', () => {
        for (const [key, m] of Object.entries(MEDIA)) {
            expect(`${m.url} ${m.caption}`, key).not.toMatch(RETIRED)
        }
    })

    it('is not among the social post photos', () => {
        expect(JSON.stringify(PHOTOS)).not.toMatch(RETIRED)
    })

    it.each(['src/app/start/StartWizard.jsx', 'src/app/app/AppLanding.jsx'])('is not on %s', path => {
        expect(source(path)).not.toMatch(RETIRED)
    })
})
