'use client'

// The event sign in the personal area (/wedding/[id]/portal?view=poster): reads the event and hands it to the
// sheet (components/EventSign), which the owner's one link shares (/manage/[token]/sign).

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '../../../../lib/firebaseClient'
import SignSheet from '@/components/EventSign/EventSign'
import { signGuestLink } from '@/lib/eventLinks'
import { isArtLook } from '@/lib/ownerLook'

export default function PosterSheet() {
    const { weddingId } = useParams()
    const [w, setW] = useState(undefined)

    useEffect(() => {
        if (!weddingId) return
        getDoc(doc(db, 'weddings', weddingId)).then(s => setW(s.exists() ? s.data() : null)).catch(() => setW(null))
    }, [weddingId])

    const artUrl = typeof w?.posterArt?.url === 'string' ? w.posterArt.url : ''
    return (
        <SignSheet
            w={w}
            guestLink={signGuestLink(weddingId, w)}
            artUrl={artUrl}
            artFirst={isArtLook(w?.posterLook)}
            moreLooks={!artUrl && (
                <a href={`/wedding/${weddingId}/portal?view=look`} style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', padding: '0 14px', borderRadius: 999, fontSize: 14, fontWeight: 700, color: '#2748E8', border: '1.5px dashed #2748E8', textDecoration: 'none' }}>עיצוב מהתמונה שלכם</a>
            )}
            notice={w === null && <p className='wt-noprint' style={{ color: '#8A1F1F', fontSize: 15 }}>לא מצאנו את האירוע. נסו להיכנס שוב מהאזור האישי.</p>}
        />
    )
}
