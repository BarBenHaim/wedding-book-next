'use client'

// /manage/[token] — the one link a book owner gets. No sign-in: the token is the key, and every
// read and write goes through /api/manage/[token].
//
// Everything about the book is here: its cover (and changing it), sending guests the page where
// they write, looking at the book, fixing blessings (./blessings), the event sign (./sign) and paying for the print.
// ?cover=1 opens straight on the cover window.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import BookLoader from '@/components/BookLoader/BookLoader'
import CoverStudio from '@/components/CoverStudio/CoverStudio'
import GlassBackdrop from '@/components/GlassStage/GlassBackdrop'
import useGlassStage from '@/components/GlassStage/useGlassStage'
import defaultStyle from '@/app/wedding/[weddingId]/viewer/defaultStyle'
import { heeboDisplay } from '@/app/fonts'
import { eventImagePath } from '@/lib/eventImageRules'
import { storage } from '@/lib/firebaseClient'
import MyBook from '@/components/numa/MyBook'
import NumaBookCover from '@/components/numa/BookCover'
import css from './home.module.css'

// Straight to storage, which takes pictures from anyone into an event's folder. The other road
// (lib/uploadEventImage) goes through a route that needs a sign-in, and this person has none.
async function upload({ weddingId, filename, blob, contentType }) {
    const sent = await uploadBytes(storageRef(storage, eventImagePath(weddingId, filename)), blob, { contentType })
    return getDownloadURL(sent.ref)
}

const countLine = n => (n === 0 ? 'עוד אין ברכות. שולחים לאורחים ומתחילים' : n === 1 ? 'ברכה אחת כבר בספר' : `${n} ברכות כבר בספר`)

export default function BookHome() {
    const { token } = useParams()
    const address = `/api/manage/${encodeURIComponent(token)}`
    const [status, setStatus] = useState('loading') // loading | invalid | error | ready
    const [book, setBook] = useState(null)
    const [picking, setPicking] = useState(false)
    const [undoing, setUndoing] = useState(false)
    const [problem, setProblem] = useState('')

    const load = useCallback(async () => {
        try {
            const res = await fetch(`${address}?home=1`, { cache: 'no-store' })
            if (res.status === 404) return setStatus('invalid')
            if (!res.ok) throw new Error(`status ${res.status}`)
            const data = await res.json()
            setBook(data)
            setStatus('ready')
            if (data.canChangeCover && new URLSearchParams(window.location.search).get('cover') === '1') setPicking(true)
        } catch (err) {
            console.error('[book home] load failed', err)
            setStatus('error')
        }
    }, [address])

    useEffect(() => { load() }, [load])

    const post = async payload => {
        const res = await fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.ok) throw new Error(data.error || `status ${res.status}`)
        setBook(b => ({ ...b, cover: data.cover, canUndoCover: data.canUndoCover }))
    }

    async function putOriginalBack() {
        setUndoing(true)
        setProblem('')
        try {
            await post({ action: 'coverUndo' })
        } catch (err) {
            console.error('[book home] undo failed', err)
            setProblem('לא הצלחנו להחזיר. נסו שוב.')
        } finally {
            setUndoing(false)
        }
    }

    // First time only (the server keeps the first one): the admin reads these to tell an owner who
    // shared the link, or started paying, from one who has not.
    const stamp = event => {
        fetch('/api/log-event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ weddingId: book.wedding.id, event }), keepalive: true }).catch(() => {})
    }

    const [sceneRef, scene] = useGlassStage()
    const watcher = useRef(null)
    const [side, setSide] = useState(0)
    // the cover takes whatever height the buttons leave
    const roomRef = useCallback(room => {
        watcher.current?.disconnect()
        if (!room) return
        const fit = () => setSide(Math.floor(Math.max(120, Math.min(room.clientWidth - 72, room.clientHeight - 66, 440))))
        fit()
        watcher.current = new ResizeObserver(fit)
        watcher.current.observe(room)
    }, [])

    if (status === 'loading') return <BookLoader />

    // a Numa book has its own screen; the link's other screens, and ?classic=1, are the ones every book has
    if (status === 'ready' && book.screens === 'numa' && !new URLSearchParams(window.location.search).get('classic')) {
        const classicPath = `/manage/${encodeURIComponent(token)}`
        return <MyBook token={token} classicPath={classicPath} coverNode={b => <NumaBookCover book={b} />} />
    }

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

    const design = { ...defaultStyle, ...book.cover }
    const share = () => `https://wa.me/?text=${encodeURIComponent(`${book.guestMessage}\n${window.location.origin}${book.guestPath}`)}`

    return (
        <main className={`${heeboDisplay.className} ${css.wrap}`} dir='rtl' ref={sceneRef}>
            <GlassBackdrop {...scene} head={96} word='' className={css.backdrop} />

            <header className={css.top}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src='/brand/logo-on-dark.png' alt='Wedding Tales' />
                <h1>{book.title ? `הספר של ${book.title}` : 'הספר שלכם'}</h1>
            </header>

            <div className={css.room} ref={roomRef}>
                {side > 0 && (
                    <div data-glass-stand className={css.book} style={{ width: side, height: side }}>
                        <BookCoverTemplate wedding={book.wedding} styleSettings={design} scaledWidth={side} scaledHeight={side} />
                    </div>
                )}
                {book.canChangeCover && (
                    <button type='button' className={css.change} onClick={() => setPicking(true)}>לשנות כריכה</button>
                )}
            </div>

            <div className={css.panel}>
                <p className={css.count}>{countLine(book.blessings)}</p>
                <a className={css.cta} href='https://wa.me/' target='_blank' rel='noopener noreferrer'
                    onClick={e => { e.currentTarget.href = share(); stamp('link_shared') }}>
                    שולחים לאורחים בוואטסאפ
                </a>
                <a className={css.row} href={book.bookPath}>לראות את הספר<i aria-hidden='true'>‹</i></a>
                <a className={css.row} href={`/manage/${encodeURIComponent(token)}/blessings`}>לתקן ברכות ותמונות<i aria-hidden='true'>‹</i></a>
                <a className={css.row} href={`/manage/${encodeURIComponent(token)}/sign`}>שלט להדפסה<i aria-hidden='true'>‹</i></a>
                {book.print && (
                    <a className={css.row} href={book.print.url} target='_blank' rel='noopener' onClick={() => stamp('balance_click')}>
                        להדפיס את הספר<span>{book.print.price} ₪</span><i aria-hidden='true'>‹</i>
                    </a>
                )}
                {book.balance && (
                    <a className={css.row} href={book.balance.url} target='_blank' rel='noopener' onClick={() => stamp('balance_click')}>
                        לשלם את היתרה ולהדפיס{book.balance.due && <span>{book.balance.due} ₪</span>}<i aria-hidden='true'>‹</i>
                    </a>
                )}
                {book.canUndoCover && (
                    <button type='button' className={css.undo} onClick={putOriginalBack} disabled={undoing}>
                        {undoing ? 'מחזירים…' : 'להחזיר את הכריכה המקורית'}
                    </button>
                )}
                {problem && <p className={css.problem} role='alert'>{problem}</p>}
            </div>

            {picking && (
                <CoverStudio
                    weddingId={book.wedding.id}
                    wedding={book.wedding}
                    design={design}
                    upload={upload}
                    onSave={(_, pick) => post({ action: 'cover', ...pick })}
                    onUndo={() => post({ action: 'coverUndo' })}
                    onClose={() => setPicking(false)}
                />
            )}
        </main>
    )
}
