'use client'

// /manage/[token]/sign: the event sign ("ברכו את …", A4) from the owner's one link. No sign-in, and
// nothing is read from Firestore here: the token is the key and /api/manage/[token] answers.

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import BookLoader from '@/components/BookLoader/BookLoader'
import SignSheet from '@/components/EventSign/EventSign'
import { heeboDisplay } from '@/app/fonts'
import { signProps } from '@/lib/ownerHome'
import css from '../home.module.css'

export default function OwnerSign() {
    const { token } = useParams()
    const key = encodeURIComponent(token)
    const [status, setStatus] = useState('loading') // loading | invalid | error | ready
    const [book, setBook] = useState(null)

    const load = useCallback(async () => {
        try {
            const res = await fetch(`/api/manage/${key}?home=1`, { cache: 'no-store' })
            if (res.status === 404) return setStatus('invalid')
            if (!res.ok) throw new Error(`status ${res.status}`)
            setBook(await res.json())
            setStatus('ready')
        } catch (err) {
            console.error('[owner sign] load failed', err)
            setStatus('error')
        }
    }, [key])

    useEffect(() => { load() }, [load])

    if (status === 'loading') return <BookLoader />

    if (status !== 'ready') {
        return (
            <div className={`${heeboDisplay.className} ${css.plain}`} dir='rtl'>
                {status === 'invalid' ? (
                    <>
                        <h1>הקישור אינו תקף</h1>
                        <p>ייתכן שהקישור בוטל או שהוא לא הועתק במלואו. כתבו לנו בוואטסאפ ונשלח קישור חדש.</p>
                    </>
                ) : (
                    <>
                        <p>לא הצלחנו לטעון את הספר</p>
                        <button type='button' onClick={() => { setStatus('loading'); load() }}>לנסות שוב</button>
                    </>
                )}
            </div>
        )
    }

    return (
        <SignSheet
            {...signProps(book)}
            back={<a href={`/manage/${key}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 15, fontWeight: 700, color: '#2748E8' }}>חזרה לספר</a>}
        />
    )
}
