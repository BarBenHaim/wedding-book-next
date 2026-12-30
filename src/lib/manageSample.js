// A made-up book behind the owner's link, for looking at the owner's screens without a real
// token: /manage/sample on a Vercel preview or in `next dev`. Never in production, and nothing
// it is sent is written anywhere: every write answers as if it was saved.

import { homeView } from '@/lib/ownerHome'

export const SAMPLE_TOKEN = 'sample'

export function sampleAllowed(env = process.env) {
    return env.VERCEL_ENV === 'preview' || env.NODE_ENV === 'development'
}

export function isSampleToken(token, env = process.env) {
    return token === SAMPLE_TOKEN && sampleAllowed(env)
}

const WEDDING = {
    eventType: 'bar_mitzvah',
    locale: 'he',
    celebrantNameHe: 'נועם',
    celebrantName: 'נועם',
    slug: 'sample-noam',
    weddingDate: '2027-03-18',
}

const ENTRIES = [
    { id: 's1', name: 'סבא וסבתא', text: 'נועם יקר שלנו, מאז שנולדת אתה האור של כל המשפחה. אנחנו מאחלים לך שתמשיך לשאול שאלות, לצחוק בקול, ולהיות הילד הטוב שאתה. אוהבים אותך עד השמיים.', imageUrl: '/numa/noam/p1.jpg' },
    { id: 's2', name: 'דודה מיכל', text: 'מזל טוב נועמי! שתמיד תהיה שמח ושתגשים כל חלום.', imageUrl: null },
    { id: 's3', name: 'יואב מהכיתה', text: 'אחי, מזל טוב! שנמשיך לשחק כדורגל עד שנהיה זקנים.', imageUrl: '/numa/noam/p2.jpg' },
    { id: 's4', name: 'משפחת לוי', text: 'נועם, מאחלים לך בר מצווה שמחה ושנים של בריאות, אהבה והצלחה.', imageUrl: '/numa/noam/p3.jpg' },
    { id: 's5', name: '', text: 'שתמיד תזכור כמה אוהבים אותך.', imageUrl: null },
]

const entry = e => ({
    kind: null, photoPosition: null, photoRotation: 0, photoReplaced: false, guestHadPhoto: Boolean(e.imageUrl),
    removedPhotoUrl: null, hasText: true, preserveLineBreaks: false, blessFor: null, timestamp: null, orderIndex: null, ...e,
})

export function sampleGet(query) {
    if (query.get('home') === '1') {
        return { ok: true, ...homeView('sample', WEDDING, ENTRIES.length), bookPath: '/demo' }
    }
    return {
        ok: true,
        wedding: { id: 'sample', title: 'נועם', eventType: WEDDING.eventType },
        entries: ENTRIES.map(entry),
        removed: [],
        removedPages: query.get('photos') === '1' ? [] : undefined,
    }
}

// The answer a real save would give, with nothing saved.
export function samplePost(body = {}) {
    const action = body.action
    if (action === 'edit') {
        const fields = {}
        if (typeof body.name === 'string') fields.name = body.name.trim()
        if (typeof body.text === 'string') fields.text = body.text
        return { ok: true, ...fields }
    }
    if (action === 'photo') return { ok: true, imageUrl: body.imageUrl || null }
    if (action === 'restorePhoto') return { ok: true, imageUrl: null }
    if (action === 'delete') return { ok: true, deleted: body.entryId }
    if (action === 'undoDelete') return { ok: true, entry: entry(ENTRIES.find(e => e.id === body.entryId) || { id: body.entryId, name: '', text: '' }) }
    if (action === 'order') return { ok: true }
    return { ok: true }
}
