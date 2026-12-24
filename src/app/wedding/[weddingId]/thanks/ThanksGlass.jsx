'use client'

// The thank-you screen of the "straight into the book" look. The guest's own page flies up and
// lands standing on the wall, where it stood while they wrote it. Once the blessing is really
// saved, the event's own cover swings shut over it: their page is in the book. A tap opens it
// again. Only draws: the upload and its retries stay in page.js.

import { Component, Suspense, lazy, useEffect, useRef, useState } from 'react'
import { heeboDisplay } from '@/app/fonts'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import GlassBackdrop from '@/components/GlassStage/GlassBackdrop'
import { pageStands } from '@/lib/glassGeometry'
import { DEMO_CHAT_URL } from '@/lib/demoBook'
import CoverFan from './CoverFan'
import { printPrice } from '@/lib/onboarding'
import css from './thanks-glass.module.css'

const BookSheet = lazy(() => import('../photo/BookSheet'))
const DRAWN = 420 // the page is drawn at this size and scaled, so its lines break as in print
const SEEN = 2100 // how long the page is looked at before the cover shuts over it

class Quiet extends Component {
    constructor(props) {
        super(props)
        this.state = { failed: false }
    }

    static getDerivedStateFromError() {
        return { failed: true }
    }

    render() {
        return this.state.failed ? null : this.props.children
    }
}

const WhatsApp = () => (
    <svg viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'>
        <path d='M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.6 1 2.7.1.2 1.8 2.8 4.5 3.9 1.7.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.8-.4Z' />
    </svg>
)

export default function ThanksGlass({
    t, locale = 'he', who = '', bookDoc = null, entry = null, noPhoto = false,
    status, arrived, pendingCount, onCheck,
    shareHref, onCopy, linkCopied, writeHref, guestCount = 0, sampleBook = '',
    pitchHref, pitchRel,
}) {
    const [view, setView] = useState({ width: 0, height: 0 })
    const [room, setRoom] = useState({ sheet: 0, head: 56 })
    const [checking, setChecking] = useState(false)
    const [shut, setShut] = useState(false)
    const [peek, setPeek] = useState(false)
    const born = useRef(0)
    const rootRef = useRef(null)
    const headRef = useRef(null)
    const innerRef = useRef(null)
    const floorRef = useRef(null)
    const dir = locale === 'he' ? 'rtl' : 'ltr'

    const phase = status === 'offline' ? 'offline' : arrived ? 'arrived' : status === 'error' ? 'error' : 'sending'

    useEffect(() => {
        // a short or sideways phone scrolls rather than squeezing the page away
        const measure = () => setView({ width: rootRef.current?.clientWidth || window.innerWidth, height: Math.max(600, window.innerHeight) })
        measure()
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
    }, [])

    useEffect(() => {
        if (typeof ResizeObserver === 'undefined') return undefined
        const measure = () => {
            const sheet = (innerRef.current?.offsetHeight || 0) + 2
            const head = headRef.current ? headRef.current.offsetTop + headRef.current.offsetHeight : 56
            setRoom(prev => (prev.sheet === sheet && prev.head === head ? prev : { sheet, head }))
        }
        const watch = new ResizeObserver(measure)
        watch.observe(innerRef.current)
        watch.observe(headRef.current)
        measure()
        return () => watch.disconnect()
    }, [])

    const stand = view.width > 0 && room.sheet > 2 ? pageStands({ width: view.width, height: view.height, sheet: room.sheet, head: room.head }) : null
    const side = stand ? Math.min(stand.side, Math.round(view.width * 0.8), 380) : 0
    const hasPage = Boolean(entry && bookDoc)
    const wedding = bookDoc?.wedding
    const arrivedNow = phase === 'arrived'

    useEffect(() => { born.current = Date.now() }, [])
    useEffect(() => {
        if (!arrivedNow || !wedding) return undefined
        const wait = hasPage ? Math.max(500, SEEN - (Date.now() - born.current)) : 300
        const timer = setTimeout(() => setShut(true), wait)
        return () => clearTimeout(timer)
    }, [arrivedNow, wedding, hasPage])

    async function check() {
        setChecking(true)
        try {
            await onCheck()
        } finally {
            setChecking(false)
        }
    }

    const title = {
        arrived: t('glassArrived'),
        sending: t('glassSending'),
        error: t('statusError'),
        offline: t('offlineTitle'),
    }[phase]

    const body = {
        arrived: hasPage ? (who ? t('glassPageFor', { name: who }) : t('glassPage')) : t(noPhoto ? 'savedBodyTextOnly' : 'savedBody'),
        sending: t('glassSendingBody'),
        error: t('glassKept'),
        offline: pendingCount > 1 ? t('offlineSavedPlural', { count: pendingCount }) : t('offlineSavedSingular'),
    }[phase]

    return (
        <div ref={rootRef} dir={dir} className={`${css.root} ${heeboDisplay.className}`}>
            <section className={css.stage} style={{ height: view.height || undefined }}>
                <GlassBackdrop width={view.width} height={view.height} ledge={stand?.ledge || 0} stands={side} head={room.head} word={who} />

                <header ref={headRef} className={css.head}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src='/brand/logo-on-dark.png' alt='Wedding Tales' />
                </header>

                {stand && (
                    <div className={`${css.page} ${hasPage || shut ? '' : css.bare}`} style={{ width: side, height: side, top: stand.ledge - side + 5 }}>
                        {hasPage && (
                            <div className={css.sheet}>
                                <div className={css.drawn} style={{ width: DRAWN, height: DRAWN, transform: `scale(${side / DRAWN})` }}>
                                    <Quiet>
                                        <Suspense fallback={null}>
                                            <BookSheet entry={entry} bookDoc={bookDoc} locale={locale} size={DRAWN} />
                                        </Suspense>
                                    </Quiet>
                                </div>
                                {phase === 'sending' && <span className={css.light} />}
                            </div>
                        )}
                        {arrivedNow && wedding && (
                            <>
                                {/* there but unseen until it swings in, so its picture is loaded by then */}
                                <div className={`${css.lid} ${shut ? css.shut : ''} ${peek ? css.peek : ''}`} aria-hidden='true'>
                                    <div className={css.board}>
                                        <div className={css.front}>
                                            <div className={css.drawn} style={{ width: DRAWN, height: DRAWN, transform: `scale(${side / DRAWN})` }}>
                                                <Quiet>
                                                    <BookCoverTemplate wedding={wedding} styleSettings={wedding.coverDesign || wedding.book?.designSettings || {}} scaledWidth={DRAWN} scaledHeight={DRAWN} />
                                                </Quiet>
                                            </div>
                                        </div>
                                        <div className={css.back} />
                                    </div>
                                </div>
                                {shut && hasPage && (
                                    <button type='button' className={css.tap} onClick={() => setPeek(open => !open)} aria-pressed={peek} aria-label={peek ? t('glassShut') : t('glassPeek')} />
                                )}
                            </>
                        )}
                    </div>
                )}

                <div className={css.glass} style={{ height: room.sheet > 2 ? room.sheet : undefined }}>
                    <div ref={innerRef} className={css.inner}>
                        <div key={phase} className={css.words} role='status'>
                            <h1>{title}</h1>
                            <p>{body}</p>
                        </div>

                        {phase === 'sending' && <span className={css.bar} aria-hidden='true'><i /></span>}

                        {phase === 'offline' && (
                            <p className={css.hint}>
                                {t('offlineHintLine1Prefix')} {t('offlineHintLine1Mid')} {t('offlineHintLine1Suffix')} {t('offlineHintLine1Suffix2')} {t('offlineHintLine2')}
                            </p>
                        )}

                        {phase !== 'arrived' && (
                            <button type='button' className={phase === 'sending' ? css.link : css.main} onClick={check} disabled={checking}>
                                {checking ? t('checking') : t('checkAgain')}
                            </button>
                        )}

                        {phase === 'offline' && <p className={css.small}>{t('tabClosable')}</p>}

                        {phase === 'arrived' && (
                            <div className={css.actions}>
                                {sampleBook ? (
                                    // the sample's visitor came from the chat: no price, no free book, back to the chat
                                    <>
                                        <a className={css.main} href={sampleBook}>לדפדף בספר</a>
                                        <a className={css.more} href={DEMO_CHAT_URL}>רוצים ספר כזה? כותבים לנו בוואטסאפ</a>
                                    </>
                                ) : (
                                    <>
                                        <a className={css.whatsapp} href={shareHref} target='_blank' rel='noopener noreferrer'>
                                            <WhatsApp />
                                            {t('glassInvite')}
                                        </a>
                                        <div className={css.pair}>
                                            <a className={css.soft} href={writeHref}>{t('writeAnother')}</a>
                                            <button type='button' className={css.soft} onClick={onCopy}>{linkCopied ? t('linkCopied') : t('copyLink')}</button>
                                        </div>
                                        {guestCount > 0 && <p className={css.small}>{t('glassCount', { count: guestCount })}</p>}
                                        <button type='button' className={css.more} onClick={() => floorRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                                            {t('glassOwn')}
                                            <svg viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.4' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'><path d='m6 9 6 6 6-6' /></svg>
                                        </button>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </section>

            {/* the guest who enjoyed it, and has an event of their own */}
            {!sampleBook && (
                <section ref={floorRef} className={css.floor}>
                    <div className={css.card}>
                        <h2>{t('glassBookTitle')}</h2>
                        <CoverFan />
                        <p>{t('pitchBody')}</p>
                        <p className={css.price}>{locale === 'he' ? t('pitchPriceFree', { price: printPrice() }) : t('pitchPrice')}</p>
                        <a className={css.main} href={pitchHref} target='_blank' rel={pitchRel}>{t('pitchCta')}</a>
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className={css.mark} src='/brand/logo-on-dark.png' alt='Wedding Tales' />
                </section>
            )}
        </div>
    )
}
