'use client'
// The price under a guest's thank-you is for a book of their own, and whether «pay at the end» is on is
// known only to the server. Today's price stands until it answers.
import { useEffect, useState } from 'react'
import { printPrice } from './onboarding'

export function useNextBookPrice(weddingId) {
    const [price, setPrice] = useState(() => printPrice())
    useEffect(() => {
        let gone = false
        fetch(`/api/print-price/${encodeURIComponent(weddingId)}`)
            .then(res => (res.ok ? res.json() : null))
            .then(json => { if (!gone && Number(json?.next) > 0) setPrice(Number(json.next)) })
            .catch(() => {})
        return () => { gone = true }
    }, [weddingId])
    return price
}
