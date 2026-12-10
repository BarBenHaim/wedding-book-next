// The token behind /b/[token], the book to look at. An event that has none gets one, once.

import { randomUUID } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'

export async function ensureViewToken(weddingRef, wedding, issuedBy) {
    const have = Array.isArray(wedding?.digitalTokens) && wedding.digitalTokens.find(t => typeof t === 'string' && t)
    if (have) return have
    const token = randomUUID()
    await weddingRef.update({
        digitalTokens: FieldValue.arrayUnion(token),
        digitalTokensIssuedAt: FieldValue.arrayUnion({ token, issuedAt: new Date().toISOString(), issuedBy }),
    })
    return token
}
