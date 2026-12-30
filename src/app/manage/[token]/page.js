'use client'

// /manage/[token] — the one link a book owner gets. No sign-in: the token is the key, and every
// read and write goes through /api/manage/[token].
//
// Everything about the book is here: sending guests the page where they write (WhatsApp or a copied
// link), the blessings (./blessings), looking at the book, its cover (picked whenever the owner wants,
// so the screen does not open on a default cover), the event sign (./sign) and paying for the print.
// ?cover=1 opens straight on the cover window. 30.12.2026: one light screen, the same for every book
// (the Numa home, components/numa/MyBook, is no longer used).

import { useCallback, useEffect, useState } from 'react'
import { BookOpen, ChevronLeft, PenLine, Printer, Signpost } from 'lucide-react'
import { useParams } from 'next/navigation'
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import BookLoader from '@/components/BookLoader/BookLoader'
import CoverStudio from '@/components/CoverStudio/CoverStudio'
import defaultStyle from '@/app/wedding/[weddingId]/viewer/defaultStyle'
import { frankRuhl, heeboDisplay } from '@/app/fonts'
import { eventImagePath } from '@/lib/eventImageRules'
import { storage } from '@/lib/firebaseClient'
import css from '@/components/Simple/simple.module.css'

// Straight to storage, which takes pictures from anyone into an event's folder. The other road
// (lib/uploadEventImage) goes through a route that needs a sign-in, and this person has none.
async function upload({ weddingId, filename, blob, contentType }) {
    const sent = await uploadBytes(storageRef(storage, eventImagePath(weddingId, filename)), blob, { contentType })
    return getDownloadURL(sent.ref)
}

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

    const [copied, setCopied] = useState(false)

    if (status === 'loading') return <BookLoader />

    if (status !== 'ready') {
        return (
            <main className={`${heeboDisplay.className} ${css.page}`} dir='rtl'>
                <div className={css.plain}>
                    {status === 'invalid' ? (
                        <>
                            <h1>הקישור אינו תקף</h1>
                            <p>ייתכן שהקישור בוטל או שהוא לא הועתק במלואו. כתבו לנו בוואטסאפ ונשלח קישור חדש.</p>
                        </>
                    ) : (
                        <>
                            <p>לא הצלחנו לטעון את הספר</p>
                            <button type='button' className={css.primary} onClick={() => { setStatus('loading'); load() }}>לנסות שוב</button>
                        </>
                    )}
                </div>
            </main>
        )
    }

    const design = { ...defaultStyle, ...book.cover }
    const guestLink = `${window.location.origin}${book.guestPath}`
    const share = () => `https://wa.me/?text=${encodeURIComponent(`${book.guestMessage}\n${guestLink}`)}`
    const base = `/manage/${encodeURIComponent(token)}`
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(guestLink)
            setCopied(true)
            stamp('link_shared')
            setTimeout(() => setCopied(false), 2500)
        } catch {
            setProblem('לא הצלחנו להעתיק. אפשר לסמן את הקישור ולהעתיק ידנית.')
        }
    }

    return (
        <main className={`${heeboDisplay.className} ${css.page}`} dir='rtl' style={{ '--serif': frankRuhl.style.fontFamily }}>
            <div className={css.column}>
                <div className={css.top} style={{ justifyContent: 'center' }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className={css.logo} src='/brand/logo.svg' alt='Wedding Tales' />
                </div>
                <div className={css.title}>
                    <h1>{book.title ? `הספר של ${book.title}` : 'הספר שלכם'}</h1>
                </div>

                <section className={css.card}>
                    <div className={css.stat}>
                        <b className={css.big}>{book.blessings || 0}</b>
                        <span>{book.blessings === 1 ? 'ברכה בספר' : 'ברכות בספר'}</span>
                    </div>
                    <p className={css.cardText} style={{ textAlign: 'center', marginTop: 10 }}>
                        שולחים לאורחים את הקישור. כל אחד כותב ברכה מהטלפון, והיא נכנסת לספר.
                    </p>
                    <div className={css.row2}>
                        <a className={css.primary} href='https://wa.me/' target='_blank' rel='noopener noreferrer'
                            onClick={e => { e.currentTarget.href = share(); stamp('link_shared') }}>
                            שליחה בוואטסאפ
                        </a>
                        <button type='button' className={css.secondary} onClick={copy}>{copied ? 'הקישור הועתק ✓' : 'העתקת הקישור'}</button>
                    </div>
                    <p className={css.linkBox}>{guestLink}</p>
                </section>

                <nav className={css.list} aria-label='הספר'>
                    <a className={css.item} href={`${base}/blessings`}>
                        <span className={css.itemIcon}><PenLine size={20} aria-hidden='true' /></span>
                        <span className={css.itemText}><b>הברכות והתמונות</b><span>לקרוא, לתקן, להחליף תמונה ולסדר</span></span>
                        <ChevronLeft className={css.chev} size={20} aria-hidden='true' />
                    </a>
                    <a className={css.item} href={book.bookPath}>
                        <span className={css.itemIcon}><BookOpen size={20} aria-hidden='true' /></span>
                        <span className={css.itemText}><b>לדפדף בספר</b><span>ככה הוא ייראה מודפס</span></span>
                        <ChevronLeft className={css.chev} size={20} aria-hidden='true' />
                    </a>
                    {book.canChangeCover && (
                        <button type='button' className={css.item} onClick={() => setPicking(true)}>
                            <span className={css.thumb}><BookCoverTemplate wedding={book.wedding} styleSettings={design} scaledWidth={42} scaledHeight={42} /></span>
                            <span className={css.itemText}><b>עיצוב הכריכה</b><span>בוחרים כריכה כשרוצים, גם בסוף</span></span>
                            <ChevronLeft className={css.chev} size={20} aria-hidden='true' />
                        </button>
                    )}
                    <a className={css.item} href={`${base}/sign`}>
                        <span className={css.itemIcon}><Signpost size={20} aria-hidden='true' /></span>
                        <span className={css.itemText}><b>שלט לאירוע</b><span>להדפיס ולהעמיד ליד הכניסה</span></span>
                        <ChevronLeft className={css.chev} size={20} aria-hidden='true' />
                    </a>
                    {book.print && (
                        <a className={css.item} href={book.print.url} target='_blank' rel='noopener' onClick={() => stamp('balance_click')}>
                            <span className={css.itemIcon}><Printer size={20} aria-hidden='true' /></span>
                            <span className={css.itemText}><b>להדפיס את הספר</b><span>כשכל הברכות בפנים</span></span>
                            <span className={css.itemEnd}>{book.print.price} ₪</span>
                        </a>
                    )}
                    {book.balance && (
                        <a className={css.item} href={book.balance.url} target='_blank' rel='noopener' onClick={() => stamp('balance_click')}>
                            <span className={css.itemIcon}><Printer size={20} aria-hidden='true' /></span>
                            <span className={css.itemText}><b>לשלם את היתרה ולהדפיס</b><span>כשכל הברכות בפנים</span></span>
                            {book.balance.due && <span className={css.itemEnd}>{book.balance.due} ₪</span>}
                        </a>
                    )}
                </nav>

                {book.canUndoCover && (
                    <button type='button' className={css.quiet} onClick={putOriginalBack} disabled={undoing}>
                        {undoing ? 'מחזירים…' : 'להחזיר את הכריכה הקודמת'}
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
