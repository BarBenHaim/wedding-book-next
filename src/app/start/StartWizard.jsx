'use client'

// The self-serve "open your blessing book" page: two screens.
//
//   1. Which event.
//   2. Names, an optional cover photo and an e-mail. No password on the web: the account gets
//      one nobody sees (lib/onboarding.throwawayPassword), the person stays signed in here and
//      comes back through the e-mailed link (/api/auth/enter-link). An address that already has
//      an account is never signed in on its say-so; it gets that link.
//
// Inside the mobile app's WebView the password stays, because the native sign-in needs it.
// The book is dressed by the server side (lib/onboarding.buildWeddingDoc), so no design step.
// After it opens, the first thing offered is writing the first blessing.
//
// The look is layers (StartScene.jsx) under glass (start-glass.css): the name typed in the form
// is the giant word behind the book, and the book on screen opens when the real one does.

import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    updateProfile,
    getIdToken,
    setPersistence,
    browserLocalPersistence,
    signOut,
} from 'firebase/auth'
import { auth, db } from '@/lib/firebaseClient'
import { recallUtm, trackBookOpened } from '@/lib/startMeasure'
import { setExpiryWeek } from '@/lib/sessionExpiry'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { PUBLIC_EVENT_TYPES, EVENT_TYPE_META, validateNewEvent, eventDisplayTitle, throwawayPassword, PRINT_PRICE, printRequestLink } from '@/lib/onboarding'
import { logEvent } from '@/lib/logEvent'
import { heeboDisplay } from '@/app/fonts'
import { EVENT_PNG_ICON } from './EventTypeIcons'
import { bakeCoverPhoto } from '@/lib/coverPhotoBake'
import { coverName, coverPictures, namedCover } from '@/lib/namedCover'
import { DEFAULT_TONE, LOOKS, lookCover, looksFor, plainArt } from '@/lib/coverLooks'
import { readPhoto } from '@/lib/coverBake'
import useCoverLook from './useCoverLook'
import { allLoaded } from '@/lib/preloadImage'
import { AUTO_DESIGNS, autoDesignKeyFor } from '@/lib/autoDesign'
import StartScene, { WIDE_FROM } from './StartScene'
import StartDone from './StartDone'
import CoverPicker from './CoverPicker'
import './start-glass.css'

// on a phone, how far from the top the field being typed in sits
const FIELD_AT = 260

const AUTO_THEME = { wedding: 'gold', birthday: 'pink', bar_mitzvah: 'blue', bat_mitzvah: 'blue' }
// Paste a Grow/Meshulam/PayPlus payment-page URL to turn the upsell
// into self-serve checkout; empty = WhatsApp conversation.
const PAY_LINK_BASIS = ''
// What stands behind the book until a name is typed.
const GHOST_NAME = { wedding: 'שקד & דור', bar_mitzvah: 'נועם', bat_mitzvah: 'תמר', birthday: 'רות' }
// The books of the first screen, one flowing into the next. Made-up names and people.
const SHOWCASE = [
    { eventType: 'bat_mitzvah', look: 'arch', tone: 'blush', name: 'תמר' },
    { eventType: 'bar_mitzvah', look: 'depth', tone: 'night', name: 'נועם', front: '/covers/samples/depth-front.jpg' },
    { eventType: 'wedding', look: 'bleed', tone: 'emerald', name: 'שיר ועומר' },
    { eventType: 'birthday', look: 'gold', tone: 'wine', name: 'רות' },
]
const sampleCover = s => lookCover({ ...s, art: `/covers/samples/${s.look}.jpg`, withPhoto: true })

function prettyDate(iso) {
    if (!iso) return ''
    try {
        return new Date(iso + 'T12:00:00').toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })
    } catch {
        return ''
    }
}

function weddingTitle(w) {
    if (w.customTitle) return w.customTitle
    if ((w.eventType || 'wedding') === 'wedding') {
        const a = (w.brideNameHe || w.brideName || '').trim()
        const b = (w.groomNameHe || w.groomName || '').trim()
        if (a || b) return [a, b].filter(Boolean).join(' & ')
    }
    return (w.celebrantNameHe || w.celebrantName || '').trim() || 'האירוע שלי'
}

export default function StartWizard() {
    const router = useRouter()
    const [step, setStep] = useState(0)
    const [data, setData] = useState({
        eventType: null, brideName: '', groomName: '', celebrantName: '', age: '', weddingDate: '', themeColor: null,
        coverPhoto: '', // baked (alpha-faded) data-URL PNG — see lib/coverPhotoBake.js
        coverStyle: 'classic', // lib/namedCover.js, or a look of lib/coverLooks.js
        coverTone: null, // null = the colour that suits the kind of event
    })
    const [account, setAccount] = useState({ mode: 'signup', name: '', email: '', password: '', show: false })
    const [user, setUser] = useState(null)
    const [authReady, setAuthReady] = useState(false)
    const [busy, setBusy] = useState(false)
    const [coverBusy, setCoverBusy] = useState(false)
    const [err, setErr] = useState('')
    const [fieldErrs, setFieldErrs] = useState({})
    const [created, setCreated] = useState(null)
    const [copied, setCopied] = useState('')
    const [linkSent, setLinkSent] = useState('') // the address an enter link went to
    const [myEvents, setMyEvents] = useState(null)
    // Inside the mobile app's WebView (/onboard) the web portal is the
    // wrong destination — everything closes back into the native app.
    const [inApp, setInApp] = useState(false)
    useEffect(() => { setInApp(typeof window !== 'undefined' && !!window.ReactNativeWebView) }, [])

    // Hide the app-shell Header + Footer while /start is mounted — the
    // mobile create screen has no site nav; the whole viewport is the
    // wizard. Same pattern as LandingClient uses on /landing.
    // Also lock html + body to the dynamic viewport height and clip
    // scroll so the wizard sits inside one screen the way the mobile
    // create flow does. Restored on unmount.
    useEffect(() => {
        const header = document.querySelector('body > header')
        const footer = document.querySelector('body > footer')
        const ph = header?.style.display
        const pf = footer?.style.display
        if (header) header.style.display = 'none'
        if (footer) footer.style.display = 'none'
        const html = document.documentElement
        const body = document.body
        const prev = {
            htmlOverflow: html.style.overflow,
            bodyOverflow: body.style.overflow,
            htmlHeight: html.style.height,
            bodyHeight: body.style.height,
        }
        html.style.overflow = 'hidden'
        body.style.overflow = 'hidden'
        html.style.height = '100dvh'
        body.style.height = '100dvh'
        return () => {
            if (header) header.style.display = ph || ''
            if (footer) footer.style.display = pf || ''
            html.style.overflow = prev.htmlOverflow
            body.style.overflow = prev.bodyOverflow
            html.style.height = prev.htmlHeight
            body.style.height = prev.bodyHeight
        }
    }, [])

    function notifyApp() {
        try {
            window.ReactNativeWebView?.postMessage(JSON.stringify({
                type: 'wt_onboarding_done',
                email: (user?.email || account.email || '').toLowerCase(),
            }))
        } catch {}
    }
    const stepRef = useRef(null)

    // A correction is being typed: the old complaint about it goes.
    useEffect(() => { setFieldErrs({}) }, [data.celebrantName, data.brideName, data.groomName])

    async function loadMyEvents(u) {
        try {
            const snap = await getDocs(query(collection(db, 'weddings'), where('ownerId', '==', u.uid)))
            const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            rows.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
            setMyEvents(rows)
        } catch {
            setMyEvents([])
        }
    }

    useEffect(() => onAuthStateChanged(auth, u => { setUser(u); setAuthReady(true) }), [])

    const mountedRef = useRef(false)
    useEffect(() => {
        if (!mountedRef.current) { mountedRef.current = true; return }
        try { stepRef.current?.scrollTo({ top: 0, behavior: 'smooth' }) } catch {}
    }, [step])

    const themeId = data.themeColor || AUTO_THEME[data.eventType] || 'gold'
    const tone = data.coverTone || DEFAULT_TONE[data.eventType] || 'night'
    const [photo, setPhoto] = useState(null) // the uploaded picture, for the looks that show it
    const shownStyle = data.coverStyle
    const withPhoto = !!photo && looksFor(true).includes(shownStyle)
    const look = useCoverLook({ photo, style: withPhoto ? shownStyle : null, tone })
    const meta = data.eventType ? EVENT_TYPE_META[data.eventType] : null
    const bothNames = data.eventType === 'wedding' && data.brideName.trim() && data.groomName.trim()

    function pickType(t) {
        setData(d => ({ ...d, eventType: t }))
        setFieldErrs({})
        setTimeout(() => setStep(1), 260)
    }

    async function submit(e) {
        e?.preventDefault?.()
        if (busy) return
        setErr('')
        setLinkSent('')
        setFieldErrs({})
        setBusy(true)
        try {
            const payload = {
                eventType: data.eventType,
                brideName: data.brideName,
                groomName: data.groomName,
                celebrantName: data.celebrantName,
                themeColor: themeId,
                ownerName: account.name,
                utm: recallUtm(window),
            }
            const check = validateNewEvent(payload)
            if (!check.ok) {
                setFieldErrs(check.errors)
                setStep(check.errors.eventType ? 0 : 1)
                return
            }

            // 1. Make sure we have a signed-in user.
            let u = user
            if (!u && !inApp && account.mode === 'signup') {
                const email = account.email.trim().toLowerCase()
                if (!/^\S+@\S+\.\S+$/.test(email)) { setErr('כתובת אימייל לא תקינה'); return }
                await setPersistence(auth, browserLocalPersistence)
                try {
                    u = (await createUserWithEmailAndPassword(auth, email, throwawayPassword())).user
                } catch (ex) {
                    if (ex?.code === 'auth/email-already-in-use') {
                        const sent = await fetch('/api/auth/enter-link', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email }),
                        }).then(r => r.ok).catch(() => false)
                        if (sent) setLinkSent(email)
                        else setErr('יש כבר חשבון עם המייל הזה. אפשר להיכנס מעמוד הכניסה.')
                    } else if (ex?.code === 'auth/invalid-email') setErr('כתובת אימייל לא תקינה')
                    else if (ex?.code === 'auth/too-many-requests') setErr('יותר מדי ניסיונות, מחכים רגע ומנסים שוב')
                    else setErr('לא הצלחנו לפתוח חשבון, נסו שוב')
                    return
                }
                setUser(u)
            } else if (!u) {
                const email = account.email.trim()
                const password = account.password
                if (!/^\S+@\S+\.\S+$/.test(email)) { setErr('כתובת אימייל לא תקינה'); return }
                if ((password || '').length < 6) { setErr('סיסמה של 6 תווים לפחות'); return }
                await setPersistence(auth, browserLocalPersistence)
                if (account.mode === 'signup') {
                    try {
                        const cred = await createUserWithEmailAndPassword(auth, email, password)
                        u = cred.user
                        if (account.name.trim()) {
                            try { await updateProfile(u, { displayName: account.name.trim() }) } catch {}
                        }
                    } catch (ex) {
                        if (ex?.code === 'auth/email-already-in-use') {
                            try {
                                const cred = await signInWithEmailAndPassword(auth, email, password)
                                u = cred.user
                            } catch {
                                setAccount(a => ({ ...a, mode: 'login' }))
                                setErr('האימייל כבר רשום אצלנו — הזינו את הסיסמה הקיימת והתחברו')
                                return
                            }
                        } else if (ex?.code === 'auth/weak-password') { setErr('הסיסמה קצרה מדי — לפחות 6 תווים'); return }
                        else if (ex?.code === 'auth/invalid-email') { setErr('כתובת אימייל לא תקינה'); return }
                        else if (ex?.code === 'auth/too-many-requests') { setErr('יותר מדי ניסיונות — חכו רגע ונסו שוב'); return }
                        else { setErr('לא הצלחנו לפתוח חשבון — נסו שוב'); return }
                    }
                } else {
                    try {
                        const cred = await signInWithEmailAndPassword(auth, email, password)
                        u = cred.user
                    } catch (ex) {
                        if (ex?.code === 'auth/user-not-found') {
                            setAccount(a => ({ ...a, mode: 'signup' }))
                            setErr('לא מצאנו חשבון עם האימייל הזה — אפשר לפתוח אחד חדש 🙂')
                        } else if (ex?.code === 'auth/too-many-requests') {
                            setErr('יותר מדי ניסיונות — חכו רגע ונסו שוב')
                        } else {
                            setErr('אימייל או סיסמה שגויים')
                        }
                        return
                    }
                }
                setUser(u)
            }

            // 2. Session cookie (portal/admin middleware) — best effort.
            const token = await getIdToken(u, true)
            try {
                await fetch('/api/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token }),
                })
                setExpiryWeek()
            } catch {}

            // 3. Create the event.
            // a look with the photo in it is painted now, at print size
            const painted = withPhoto ? await look.paint().catch(() => null) : null
            const res = await fetch('/api/onboarding/create-event', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({
                    ...payload,
                    // also what a failed look falls back to; a very heavy one stays behind, so the request fits
                    coverPhoto: data.coverPhoto && !(painted && data.coverPhoto.length > 2_400_000) ? data.coverPhoto : undefined,
                    coverStyle: shownStyle,
                    coverTone: tone,
                    coverArt: painted?.art,
                    coverFront: painted?.front,
                }),
            })
            const json = await res.json().catch(() => ({}))
            if (!res.ok) {
                if (json?.errors && typeof json.errors === 'object') {
                    setFieldErrs(json.errors)
                    setStep(json.errors.eventType ? 0 : 1)
                }
                setErr(json?.message || 'משהו השתבש — נסו שוב עוד רגע')
                if (res.status === 403 && json?.error === 'limit' && u) loadMyEvents(u)
                return
            }
            try { localStorage.setItem('weddingId', json.weddingId) } catch {}
            setCreated(json)
            trackBookOpened(window, json.weddingId)
            setStep(4)
            // Inside the mobile app's WebView (/onboard) — tell the app the
            // account+event exist so it can bounce back to native sign-in
            // with the email prefilled. No-op in a regular browser.
            try {
                window.ReactNativeWebView?.postMessage(JSON.stringify({
                    type: 'wt_onboarding_done',
                    email: (u?.email || account.email || '').toLowerCase(),
                }))
            } catch {}
        } finally {
            setBusy(false)
        }
    }

    // ── Optional cover photo (step 1) ─────────────────────────────
    // Baked client-side into an alpha-faded PNG (lib/coverPhotoBake.js)
    // so the live preview AND the real cover render the same blend.
    async function onCoverFile(e) {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        if (!/^image\//.test(f.type || '')) { setErr('אפשר להעלות רק קובץ תמונה'); return }
        setCoverBusy(true)
        setErr('')
        try {
            const [baked, picture] = await Promise.all([bakeCoverPhoto(f), readPhoto(f)])
            setPhoto(picture)
            look.recentre()
            // a new photo shows the look that does the most with it
            setData(d => ({ ...d, coverPhoto: baked, coverStyle: 'depth' }))
        } catch {
            setErr('לא הצלחנו לעבד את התמונה — נסו תמונה אחרת')
        } finally {
            setCoverBusy(false)
        }
    }

    function removePhoto() {
        setPhoto(null)
        setData(d => ({ ...d, coverPhoto: '', coverStyle: LOOKS[d.coverStyle]?.photo === 'need' ? 'classic' : d.coverStyle }))
    }

    function copy(key, text) {
        try {
            navigator.clipboard.writeText(text)
            setCopied(key)
            setTimeout(() => setCopied(''), 1600)
        } catch {}
    }

    // ── The picture ───────────────────────────────────────────────
    // On the first screen the book shows covers one after another, until a kind is pointed at.
    const [peek, setPeek] = useState(null)
    const [turn, setTurn] = useState(0)
    useEffect(() => {
        if (step !== 0 || peek || matchMedia('(prefers-reduced-motion: reduce)').matches) return
        const t = setInterval(() => setTurn(n => (n + 1) % SHOWCASE.length), 5200)
        return () => clearInterval(t)
    }, [step, peek])

    // On a phone the keyboard takes half the screen, so the picture folds up while a field is typed in,
    // and that field is brought to the same spot above the keyboard.
    const [typing, setTyping] = useState(false)
    const pressed = useRef(false)
    useEffect(() => {
        const down = () => { pressed.current = true }
        const up = () => { pressed.current = false }
        window.addEventListener('pointerdown', down, true)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        return () => {
            window.removeEventListener('pointerdown', down, true)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
        }
    }, [])
    // Unfold only after the finger is up: unfolding under it moves the button away before the tap counts.
    const unfold = () => setTimeout(() => { if (!document.activeElement?.dataset?.field) setTyping(false) }, 120)
    const fieldFocus = {
        'data-field': true,
        onFocus: e => {
            // a wide screen, or a mouse: no keyboard is going to cover anything
            if (window.innerWidth >= WIDE_FROM || matchMedia('(pointer: fine)').matches) return
            const input = e.currentTarget
            // Everything moves now, inside the tap and with no animation: a phone that still sees the
            // field behind its keyboard lifts the whole page, and our fold then lifted it a second time.
            flushSync(() => setTyping(true))
            const box = stepRef.current
            if (box) box.scrollTop += input.getBoundingClientRect().top - FIELD_AT
        },
        onBlur: () => {
            if (!pressed.current) return unfold()
            const after = () => {
                window.removeEventListener('pointerup', after)
                window.removeEventListener('pointercancel', after)
                unfold()
            }
            window.addEventListener('pointerup', after)
            window.addEventListener('pointercancel', after)
        },
    }
    // If the phone lifts the page anyway, put it back, but only when the field stays in sight there.
    useEffect(() => {
        const view = window.visualViewport
        if (!typing || !view) return
        const settle = () => {
            const field = document.activeElement
            if (!field?.dataset?.field || view.scale > 1.01) return // zoomed in by hand
            if (!(window.scrollY > 0 || view.offsetTop > 0)) return
            if (field.getBoundingClientRect().bottom + 8 <= view.height) window.scrollTo(0, 0)
        }
        view.addEventListener('resize', settle)
        view.addEventListener('scroll', settle)
        window.addEventListener('scroll', settle)
        return () => {
            view.removeEventListener('resize', settle)
            view.removeEventListener('scroll', settle)
            window.removeEventListener('scroll', settle)
        }
    }, [typing])
    // Focus the name on a computer only; on a phone it would open the keyboard over the picture.
    const nameRef = useRef(null)
    useEffect(() => {
        if (step === 1 && matchMedia('(pointer: fine)').matches) nameRef.current?.focus({ preventScroll: true })
    }, [step])

    const pointed = peek || (step === 0 ? data.eventType : null)
    const sample = pointed
        ? { eventType: pointed, style: 'classic', name: GHOST_NAME[pointed] } // what picking it gives
        : SHOWCASE[turn]
    const shownType = step === 0 ? sample.eventType : data.eventType
    // From the second screen on, the book wears the cover the server will write for it.
    const name = coverName(data)
    const own = step === 0 ? null
        : LOOKS[shownStyle] && !withPhoto
            ? lookCover({ look: shownStyle, tone, name, art: plainArt(shownStyle, tone) })
            : withPhoto && look.painted
                ? lookCover({ ...look.painted, name, withPhoto: true })
                : null
    const design = step === 0
        ? (sample.look ? sampleCover(sample) : namedCover(sample))
        : own || namedCover({ eventType: data.eventType, style: 'classic', name, photoUrl: data.coverPhoto })
    // fetched ahead, so a turn or a tap on a thumbnail starts at once
    useEffect(() => {
        const next = step === 0
            ? coverPictures(sampleCover(SHOWCASE[(turn + 1) % SHOWCASE.length]))
            : [`/covers/named/${data.eventType}.webp`, ...looksFor(false).map(l => plainArt(l, tone))]
        allLoaded(next)
    }, [step, turn, data.eventType, tone])
    const names = data.eventType === 'wedding'
        ? [data.brideName.trim(), data.groomName.trim()].filter(Boolean).join(' & ')
        : data.celebrantName.trim()
    const word = step === 0 ? 'ברכות' : names || GHOST_NAME[data.eventType] || 'ברכות'
    const mode = step === 0 ? 'choose' : step === 4 ? 'open' : 'fill'

    const onGeometry = g => {
        const el = stepRef.current
        if (el) el.style.setProperty('--ledge', `${g.ledge}px`)
    }
    // a soft light follows the finger or the mouse across the glass
    const glow = e => {
        const r = e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
        e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
    }

    const [formGone, setFormGone] = useState(false)
    useEffect(() => {
        if (step !== 4) return setFormGone(false)
        const t = setTimeout(() => setFormGone(true), 420)
        return () => clearTimeout(t)
    }, [step])

    const askPassword = inApp || account.mode === 'login'
    const doneTitle = created ? eventDisplayTitle({ ...data, eventType: data.eventType }) : ''
    const typeIndex = Math.max(0, PUBLIC_EVENT_TYPES.indexOf(data.eventType))

    return (
        <div className={`wtg step-${step} ${typing ? 'is-typing' : ''}`} dir='rtl' style={{ '--font': heeboDisplay.style.fontFamily }}>
            <StartScene
                mode={mode}
                typing={typing}
                word={word}
                ghost={step === 1 && !names}
                design={design}
                coverLabel={`כריכת ספר הברכות: ${EVENT_TYPE_META[shownType]?.label || ''}`}
                slow={step === 0 && !pointed}
                turnId={design.coverLook ? `${design.coverLook}|${design.coverTone}` : null}
                onDrag={step === 1 && own && withPhoto ? look.move : null}
                pageArt={AUTO_DESIGNS[autoDesignKeyFor(shownType)].backgroundUrl}
                busy={busy}
                openName={doneTitle}
                onGeometry={onGeometry}
            />

            <div className='wtg-scroll' ref={stepRef}>
                <header className='wtg-top'>
                    <Link href='https://weddingtales.co.il' className='wtg-logo' aria-label='Wedding Tales'>
                        <img src='/brand/logo.svg' alt='Wedding Tales' />
                    </Link>
                    {step === 1 ? (
                        <button type='button' className='wtg-pill' onClick={() => { setErr(''); setStep(0) }}>→ חזרה</button>
                    ) : (
                        <Link href='/login' className='wtg-pill'>כניסה לחשבון</Link>
                    )}
                </header>

                {step === 0 && (
                    <>
                        <p className='wtg-headline'>
                            האורחים כותבים.<br />אתם מקבלים ספר.
                            <small>עמוד ברכות לאורחים, ספר דיגיטלי חי, והכול מוכן בדקה אחת, בחינם.</small>
                        </p>
                        <section className='wtg-glass wtg-choose' onPointerMove={glow} aria-labelledby='wtg-ask'>
                            <p className='wtg-lead'>האורחים כותבים. אתם מקבלים ספר.</p>
                            <h1 id='wtg-ask'>איזה אירוע חוגגים?</h1>
                            <div className='wtg-types' onPointerLeave={() => setPeek(null)}>
                                {PUBLIC_EVENT_TYPES.map(t => (
                                    <button
                                        type='button'
                                        key={t}
                                        className={`wtg-type ${data.eventType === t ? 'sel' : ''}`}
                                        onClick={() => pickType(t)}
                                        onPointerEnter={e => { if (e.pointerType === 'mouse') setPeek(t) }}
                                        onFocus={() => setPeek(t)}
                                    >
                                        {EVENT_PNG_ICON[t]
                                            ? <img src={EVENT_PNG_ICON[t]} alt='' />
                                            : <i>{EVENT_TYPE_META[t].emoji}</i>}
                                        <span>{EVENT_TYPE_META[t].label}</span>
                                    </button>
                                ))}
                            </div>
                            <ul className='wtg-trust' aria-label='מה מקבלים'>
                                <li>אירוע ראשון במתנה</li>
                                <li>בלי כרטיסי אשראי</li>
                                <li>מוכן תוך דקה</li>
                            </ul>
                            <p className='wtg-note'>ספר מודפס בכריכה קשה: {PRINT_PRICE} ₪, רק אם תרצו</p>
                        </section>
                    </>
                )}

                {(step === 1 || (step === 4 && !formGone)) && meta && (
                    <form className={`wtg-glass wtg-panel ${step === 4 ? 'is-leaving' : ''}`} onSubmit={submit} onPointerMove={glow} noValidate>
                        <div className='wtg-segment' role='radiogroup' aria-label='סוג האירוע'>
                            <span className='wtg-drop' style={{ '--i': typeIndex }} aria-hidden='true'><b key={typeIndex} /></span>
                            {PUBLIC_EVENT_TYPES.map(t => (
                                <button
                                    type='button'
                                    role='radio'
                                    aria-checked={data.eventType === t}
                                    key={t}
                                    onClick={() => { setData(d => ({ ...d, eventType: t })); setFieldErrs({}) }}
                                >
                                    {EVENT_TYPE_META[t].label}
                                </button>
                            ))}
                        </div>

                        <h1>למי הספר?</h1>

                        {data.eventType === 'wedding' ? (
                            <div className='wtg-two'>
                                <label className='wtg-field'>
                                    <span>שם הכלה</span>
                                    <input
                                        ref={nameRef}
                                        {...fieldFocus}
                                        value={data.brideName}
                                        onChange={e => setData(d => ({ ...d, brideName: e.target.value }))}
                                        placeholder='שקד'
                                        maxLength={40}
                                        aria-invalid={!!fieldErrs.brideName}
                                    />
                                    {fieldErrs.brideName && <em role='alert'>{fieldErrs.brideName}</em>}
                                </label>
                                <label className='wtg-field'>
                                    <span>שם החתן</span>
                                    <input
                                        {...fieldFocus}
                                        value={data.groomName}
                                        onChange={e => setData(d => ({ ...d, groomName: e.target.value }))}
                                        placeholder='דור'
                                        maxLength={40}
                                        aria-invalid={!!fieldErrs.groomName}
                                    />
                                    {fieldErrs.groomName && <em role='alert'>{fieldErrs.groomName}</em>}
                                </label>
                            </div>
                        ) : (
                            <label className='wtg-field'>
                                <span>{data.eventType === 'birthday' ? 'שם בעל/ת השמחה' : 'שם החוגג/ת'}</span>
                                <input
                                    ref={nameRef}
                                    {...fieldFocus}
                                    value={data.celebrantName}
                                    onChange={e => setData(d => ({ ...d, celebrantName: e.target.value }))}
                                    placeholder={data.eventType === 'birthday' ? 'רות' : 'נועם'}
                                    maxLength={40}
                                    aria-invalid={!!fieldErrs.celebrantName}
                                />
                                {fieldErrs.celebrantName && <em role='alert'>{fieldErrs.celebrantName}</em>}
                            </label>
                        )}

                        <CoverPicker
                            eventType={data.eventType}
                            style={shownStyle}
                            tone={tone}
                            name={name}
                            photo={data.coverPhoto}
                            thumbs={look.thumbs}
                            busy={coverBusy}
                            onStyle={s => setData(d => ({ ...d, coverStyle: s }))}
                            onTone={t => setData(d => ({ ...d, coverTone: t }))}
                            onFile={onCoverFile}
                            onRemove={removePhoto}
                        />

                        {/* signing up signs them in half way through: the form must not change under them */}
                        {authReady && user && !((busy || step === 4) && account.email) ? (
                            <div className='wtg-box'>
                                <p>מחוברים בתור <b dir='ltr'>{user.email}</b></p>
                                <button type='button' className='wtg-link' onClick={() => signOut(auth).then(() => setUser(null)).catch(() => {})}>
                                    להשתמש בחשבון אחר
                                </button>
                            </div>
                        ) : (
                            <>
                                <label className='wtg-field'>
                                    <span>אימייל <i>(לשם נשלח את הספר)</i></span>
                                    <input
                                        {...fieldFocus}
                                        type='email'
                                        dir='ltr'
                                        value={account.email}
                                        onChange={e => setAccount(a => ({ ...a, email: e.target.value }))}
                                        placeholder='name@example.com'
                                        autoComplete='email'
                                    />
                                </label>
                                {askPassword && (
                                    <label className='wtg-field'>
                                        <span>סיסמה</span>
                                        <div className='wtg-pw'>
                                            <input
                                                {...fieldFocus}
                                                type={account.show ? 'text' : 'password'}
                                                dir='ltr'
                                                value={account.password}
                                                onChange={e => setAccount(a => ({ ...a, password: e.target.value }))}
                                                placeholder={account.mode === 'signup' ? 'לפחות 6 תווים' : '••••••••'}
                                                autoComplete={account.mode === 'signup' ? 'new-password' : 'current-password'}
                                            />
                                            <button type='button' onClick={() => setAccount(a => ({ ...a, show: !a.show }))}>
                                                {account.show ? 'הסתרה' : 'הצגה'}
                                            </button>
                                        </div>
                                    </label>
                                )}
                            </>
                        )}

                        {err && <div className='wtg-box is-error' role='alert'>{err}</div>}
                        {linkSent && (
                            <div className='wtg-box' role='status'>
                                <p>כבר יש חשבון עם <b dir='ltr'>{linkSent}</b>. שלחנו לשם קישור כניסה, לוחצים עליו ונכנסים.</p>
                            </div>
                        )}

                        {Array.isArray(myEvents) && myEvents.length > 0 && (
                            <div className='wtg-box wtg-mine'>
                                <b>האירועים שכבר בחשבון שלכם</b>
                                {myEvents.map(w => (
                                    <div className='row' key={w.id}>
                                        <div>
                                            <b>{weddingTitle(w)}</b>
                                            <span>{EVENT_TYPE_META[w.eventType]?.label || 'אירוע'}{w.weddingDate ? ` · ${prettyDate(typeof w.weddingDate === 'string' ? w.weddingDate : '')}` : ''}</span>
                                        </div>
                                        {!inApp && <a className='wtg-mini' href={`/wedding/${w.id}/portal`}>כניסה ←</a>}
                                    </div>
                                ))}
                                {inApp ? (
                                    <button type='button' className='wtg-cta' onClick={notifyApp}>
                                        ממשיכים באפליקציה, האירועים שם ←
                                    </button>
                                ) : (
                                    <Link className='wtg-link' href='/my'>לניהול כל האירועים שלי</Link>
                                )}
                            </div>
                        )}

                        <button className='wtg-cta' type='submit' disabled={busy || coverBusy} aria-busy={busy}>
                            {busy || step === 4 ? 'פותחים את הספר…' : 'פותחים את הספר בחינם'}
                        </button>
                        {!(authReady && user) && (
                            <button
                                type='button'
                                className='wtg-link'
                                onClick={() => { setErr(''); setLinkSent(''); setAccount(a => ({ ...a, mode: a.mode === 'signup' ? 'login' : 'signup' })) }}
                            >
                                {account.mode === 'signup' ? 'כבר יש לכם סיסמה? התחברו' : 'פתיחה חדשה, בלי סיסמה'}
                            </button>
                        )}
                        <p className='wtg-note'>חינם · בלי כרטיס אשראי</p>
                    </form>
                )}

                {step === 4 && created && formGone && (
                    <StartDone
                        title={doneTitle}
                        links={created.links}
                        wedding={data.eventType === 'wedding'}
                        inApp={inApp}
                        onApp={notifyApp}
                        onShare={() => logEvent(created.weddingId, 'link_shared')}
                        onManage={() => router.push(`/wedding/${created.weddingId}/portal`)}
                        copied={copied === 'guest'}
                        onCopy={() => copy('guest', created.links?.guest)}
                        payHref={PAY_LINK_BASIS || printRequestLink(doneTitle)}
                        onPointerMove={glow}
                    />
                )}
            </div>
        </div>
    )
}
