'use client'

// The guest's blessing page, one screen for every event.
//
// 31.12.2026, third look (the owner: "nicer, clearer, more comfortable, a bit bigger, and take
// out what is not needed"; then: no notebook lines, nothing tired). An evening scene at the top,
// navy with warm lights and the gold city, the name large in cream; under it one crisp white card,
// written like a letter: the blessing, the signature, one photo tile, one gold send button. Taken out: the logo at the top, the lead line, the two camera/gallery buttons (the phone's
// own picker offers both), the cropper, the book preview and the "under a minute" line.
// This file only draws: the words, the photo and the sending live in the blessing page
// (photo/page.js), which also keeps the draft through a reload. Its camera props stay unused here.

import { useEffect, useRef, useState } from 'react'
import { frankRuhl, frankRuhlHeavy, heeboDisplay } from '@/app/fonts'
import { countState, sendTap } from '@/lib/bookWrite'
import css from './guest-write.module.css'

const PATHS = {
    photo: 'M6.8 6.2A2.3 2.3 0 0 1 5.2 7.2l-1.1.2C3 7.6 2.25 8.5 2.25 9.6V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.6c0-1.1-.75-2-1.8-2.2l-1.14-.17a2.3 2.3 0 0 1-1.64-1.05l-.82-1.32a2.2 2.2 0 0 0-1.74-1.04 49 49 0 0 0-5.23 0 2.2 2.2 0 0 0-1.74 1.04ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    send: 'M20 4 3.5 11.2l6.2 2.1M20 4l-5 16-5.3-6.7M20 4 9.7 13.3V19l3-3.2',
    close: 'M6 6l12 12M18 6 6 18',
}
const Icon = ({ name }) => (
    <svg viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
        <path d={PATHS[name]} />
    </svg>
)

export default function BookWrite({
    t, dir = 'rtl', who = '', formCopy, twinsPicker = null, extra = null, hasGreeting = false,
    name, setName, text, setText, maxChars,
    photoUrl, photoRequired, photoNudge, missingPhoto, onPick, onClearPhoto,
    submitting, onSubmit,
}) {
    const [needText, setNeedText] = useState(false)
    const textRef = useRef(null)
    const photoRef = useRef(null)
    const count = countState(text, maxChars)

    // The sheet grows with the words, so a long blessing is read whole while it is written.
    useEffect(() => {
        const box = textRef.current
        if (!box) return
        box.style.height = 'auto'
        box.style.height = `${Math.max(232, box.scrollHeight + 2)}px`
    }, [text])

    useEffect(() => { if (text.trim()) setNeedText(false) }, [text])

    // a send without a required photo shows where the photo goes
    useEffect(() => {
        if (photoNudge && missingPhoto) photoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, [photoNudge, missingPhoto])

    const tapSend = e => {
        e?.preventDefault?.()
        const next = sendTap({ text, missingPhoto })
        if (next === 'text') {
            setNeedText(true)
            textRef.current?.focus()
            return undefined
        }
        if (next === 'photo') photoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        return onSubmit(e)
    }

    const pick = e => {
        const file = e.target.files?.[0]
        if (file) onPick(file)
        e.target.value = ''
    }

    const title = who ? t('easyTitleFor', { name: who }) : t('easyTitle')
    const ask = formCopy?.blessingLabel || (who ? t('bookAskFor', { name: who }) : t('bookAsk'))
    const sendLabel = submitting ? t('submitting') : formCopy?.momentSubmit || t('easySend')

    return (
        <div dir={dir} className={`${css.root} ${heeboDisplay.className}`} style={{ '--gw-serif': frankRuhl.style.fontFamily }}>
            <header className={`${css.hero} ${hasGreeting ? css.greeted : ''}`}>
                <h1 aria-label={title}>
                    <span className={css.kicker}>{t('easyKicker')}</span>
                    <span className={`${css.name} ${frankRuhlHeavy.className}`}>{who || t('easyTitle')}</span>
                </h1>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={css.divider} src='/guest/divider-gold.webp' alt='' aria-hidden='true' />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={css.heroCity} src='/guest/skyline.webp' alt='' aria-hidden='true' />
            </header>

            <main className={css.column}>
                {twinsPicker && <div className={css.twins}>{twinsPicker}</div>}

                <form className={css.card} onSubmit={tapSend} noValidate>
                    <label className={css.field}>
                        <span className={css.label}>{ask}</span>
                        <textarea
                            ref={textRef}
                            className={css.blessing}
                            value={text}
                            maxLength={maxChars}
                            placeholder={formCopy?.blessingPlaceholder || t('easyTextPlaceholder')}
                            aria-invalid={needText || undefined}
                            aria-describedby='gw-count'
                            onChange={e => setText(e.target.value.slice(0, maxChars))}
                        />
                        <span id='gw-count' className={`${css.count} ${css[count.level] || ''}`} aria-live='polite'>
                            <em>{count.level === 'full' ? t('easyFull') : count.level === 'near' ? t('bookCharsLeft', { count: count.left }) : ''}</em>
                            <b>{t('charCount', { used: count.used, max: maxChars })}</b>
                        </span>
                        {needText && <span role='alert' className={css.alert}>{t('easyNeedText')}</span>}
                    </label>

                    <label className={css.field}>
                        <span className={css.label}>{formCopy?.nameLabel || t('bookNameHeading')}</span>
                        <input
                            type='text'
                            className={css.signature}
                            autoComplete='name'
                            enterKeyHint='done'
                            maxLength={60}
                            value={name}
                            placeholder={formCopy?.namePlaceholder || t('easyNamePlaceholder')}
                            aria-label={t('easySign')}
                            onChange={e => setName(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
                        />
                    </label>

                    <div className={css.field} ref={photoRef}>
                        {photoNudge && missingPhoto && <span role='alert' className={css.alert}>{t('photoRequiredNudge')}</span>}
                        {photoUrl ? (
                            <div className={css.chosen}>
                                <label className={css.chosenPick} aria-label={t('easyChangePhoto')}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={photoUrl} alt='' />
                                    <input type='file' accept='image/*' onChange={pick} />
                                </label>
                                <button type='button' className={css.remove} onClick={onClearPhoto} aria-label={t('easyRemovePhoto')}>
                                    <Icon name='close' />
                                </button>
                            </div>
                        ) : (
                            <label className={css.photoTile}>
                                <span className={css.photoIcon}><Icon name='photo' /></span>
                                <span className={css.photoText}>
                                    <b>{formCopy?.momentPhotoTitle || t('easyAddPhoto')}</b>
                                    <small>{photoRequired ? t('easyRequired') : t('easyOptional')}</small>
                                </span>
                                <input type='file' accept='image/*' onChange={pick} />
                            </label>
                        )}
                    </div>

                    <button type='submit' className={css.send} disabled={submitting}>
                        <Icon name='send' />
                        {sendLabel}
                    </button>
                </form>

                {extra && <div className={css.extra}>{extra}</div>}

                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={css.logo} src='/brand/logo.svg' alt='Wedding Tales' />
            </main>
        </div>
    )
}
