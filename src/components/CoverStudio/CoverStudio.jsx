'use client'

// Choosing a cover from the design screen: the house paintings and the looks of /start
// (lib/coverLooks), with the name as the only writing. Nothing is saved until the button is pressed,
// and the cover that was there can be put back while the window is open.

import { useEffect, useMemo, useRef, useState } from 'react'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import GlassBackdrop from '@/components/GlassStage/GlassBackdrop'
import useGlassStage from '@/components/GlassStage/useGlassStage'
import useCoverLook from '@/app/start/useCoverLook'
import { heeboDisplay } from '@/app/fonts'
import { readPhoto } from '@/lib/coverBake'
import { DEFAULT_TONE, LOOKS, TONES, choicesFor, coverBack, goldOn, lookCover, plainArt, wearCover } from '@/lib/coverLooks'
import { lookNames } from '@/lib/ownerLook'
import { uploadEventImage } from '@/lib/uploadEventImage'
import css from './CoverStudio.module.css'

const letterOf = name => Array.from(name || '')[0] || 'א'

export default function CoverStudio({ weddingId, wedding, design, onSave, onClose, upload = uploadEventImage }) {
    const type = wedding?.eventType || 'wedding'
    const [name, setName] = useState(() => (design?.coverNameStyle && design.coverTitle) || lookNames(wedding))
    const [look, setLook] = useState(design?.coverLook || null)
    const [tone, setTone] = useState(() => (TONES[design?.coverTone] ? design.coverTone : DEFAULT_TONE[type] || 'night'))
    const [photo, setPhoto] = useState(null) // the chosen picture, as a canvas
    const [small, setSmall] = useState('') // the same, tiny, for its button
    const [reading, setReading] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [saved, setSaved] = useState(null) // { before } after a save

    const choices = useMemo(() => choicesFor(type, !!photo), [type, photo])
    const chosen = choices.includes(look) ? look : choices[0]
    const withPhoto = !!photo && LOOKS[chosen].photo !== 'no'
    const baked = useCoverLook({
        photo,
        style: withPhoto ? chosen : null,
        tone,
        looks: choices.filter(c => LOOKS[c].photo !== 'no').join(' '),
    })

    // while a new picture is being painted the one before stays up, with its own places for the name
    const shown = withPhoto
        ? baked.painted && { look: baked.painted.look, tone: baked.painted.tone, art: baked.painted.art, front: baked.painted.front }
        : { look: chosen, tone, art: plainArt(chosen, tone) }
    const preview = shown
        ? wearCover(design, lookCover({ ...shown, name: name.trim(), withPhoto }))
        : design

    const [sceneRef, scene] = useGlassStage()
    const roomRef = useRef(null)
    const [side, setSide] = useState(0)
    useEffect(() => {
        const room = roomRef.current
        if (!room) return undefined
        const fit = () => setSide(Math.floor(Math.max(160, Math.min(room.clientWidth - 40, room.clientHeight - 72, 620))))
        fit()
        const watch = new ResizeObserver(fit)
        watch.observe(room)
        return () => watch.disconnect()
    }, [])

    useEffect(() => {
        const onKey = e => { if (e.key === 'Escape' && !saving) onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose, saving])

    const drag = useRef(null)
    const startDrag = e => {
        if (!withPhoto) return
        e.currentTarget.setPointerCapture?.(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY }
    }
    const onDrag = e => {
        if (!drag.current) return
        baked.move((e.clientX - drag.current.x) / side, (e.clientY - drag.current.y) / side)
        drag.current = { x: e.clientX, y: e.clientY }
    }
    const endDrag = () => { drag.current = null }

    const touched = () => { setSaved(null); setError('') }

    async function onFile(e) {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        touched()
        setReading(true)
        try {
            const canvas = await readPhoto(file)
            const tiny = document.createElement('canvas')
            tiny.width = tiny.height = 96
            const k = 96 / Math.min(canvas.width, canvas.height)
            tiny.getContext('2d').drawImage(canvas, (96 - canvas.width * k) / 2, 0, canvas.width * k, canvas.height * k)
            baked.recentre()
            setPhoto(canvas)
            setSmall(tiny.toDataURL('image/jpeg', 0.8))
            setLook('depth')
        } catch {
            setError('לא הצלחנו לקרוא את התמונה. נסו תמונה אחרת.')
        } finally {
            setReading(false)
        }
    }

    function removePhoto() {
        touched()
        setPhoto(null)
        setSmall('')
        setLook(null)
    }

    async function send(kind, dataUrl) {
        const blob = await (await fetch(dataUrl)).blob()
        // a new name every time: a picture of an event is never written over, and the old cover stays whole
        const filename = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
        return upload({ weddingId, filename, blob, contentType: 'image/jpeg' })
    }

    async function save() {
        if (saving) return
        setSaving(true)
        setError('')
        try {
            let art = plainArt(chosen, tone)
            let front = null
            if (withPhoto) {
                const full = await baked.paint()
                art = await send('cover-look', full.art)
                front = full.front ? await send('cover-front', full.front) : null
            }
            const next = wearCover(design, lookCover({ look: chosen, tone, name: name.trim(), art, front, withPhoto }))
            await onSave(next)
            setSaved({ before: design })
        } catch (e) {
            console.error('[cover] save failed', e)
            setError('הכריכה לא נשמרה. בדקו את החיבור ונסו שוב.')
        } finally {
            setSaving(false)
        }
    }

    async function putBack() {
        setSaving(true)
        setError('')
        try {
            await onSave(coverBack(saved.before))
            setSaved(null)
            onClose()
        } catch (e) {
            console.error('[cover] undo failed', e)
            setError('לא הצלחנו להחזיר. נסו שוב.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className={`${heeboDisplay.className} ${css.wrap}`} dir='rtl' role='dialog' aria-modal='true' aria-label='בחירת כריכה'>
            <div className={css.stage} ref={sceneRef}>
                {/* no giant name behind: the cover above it already says it */}
                <GlassBackdrop {...scene} head={64} word='' className={css.backdrop} />
                <button type='button' className={css.close} onClick={onClose} disabled={saving} aria-label='סגירה'>✕</button>
                <div className={css.room} ref={roomRef}>
                    {side > 0 && (
                        <div
                            data-glass-stand
                            className={`${css.book} ${withPhoto ? css.canDrag : ''}`}
                            style={{ width: side, height: side }}
                            onPointerDown={startDrag}
                            onPointerMove={onDrag}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                        >
                            <BookCoverTemplate wedding={wedding} styleSettings={preview} scaledWidth={side} scaledHeight={side} />
                        </div>
                    )}
                </div>
            </div>

            <div className={css.panel}>
                <div className={css.scroll}>
                    <div className={css.head}>
                        <h2>בחירת כריכה</h2>
                        <span aria-live='polite'>{LOOKS[chosen].label}</span>
                    </div>

                    <div className={css.tiles} role='group' aria-label='עיצוב הכריכה'>
                        {photo ? (
                            <button type='button' className={`${css.tile} ${css.photoOn}`} onClick={removePhoto} aria-label='הסרת התמונה' style={{ backgroundImage: `url(${small})` }}>
                                <i aria-hidden='true'>✕</i>
                            </button>
                        ) : (
                            <label className={`${css.tile} ${css.add}`} aria-busy={reading}>
                                <i aria-hidden='true'>{reading ? '…' : '+'}</i>
                                תמונה
                                <input type='file' accept='image/*' onChange={onFile} disabled={reading} />
                            </label>
                        )}
                        {choices.map(c => {
                            const mine = !!photo && LOOKS[c].photo !== 'no'
                            const picture = mine ? baked.thumbs[c] : plainArt(c, tone).replace('.jpg', '-s.jpg')
                            return (
                                <button
                                    type='button'
                                    key={c}
                                    // a painting is told apart by what is at its foot
                                    className={`${css.tile} ${!mine && LOOKS[c].painting ? css.fromFoot : ''}`}
                                    aria-pressed={chosen === c}
                                    aria-label={LOOKS[c].label}
                                    title={LOOKS[c].label}
                                    style={picture ? { backgroundImage: `url(${picture})` } : undefined}
                                    onClick={() => { touched(); setLook(c) }}
                                >
                                    {!mine && !LOOKS[c].painting && (
                                        <b aria-hidden='true' style={{ color: c === 'gold' ? goldOn(tone) : TONES[tone].ink }}>
                                            {letterOf(name)}
                                        </b>
                                    )}
                                </button>
                            )
                        })}
                    </div>

                    {!LOOKS[chosen].painting && (
                        <div className={css.tones} role='group' aria-label='צבע הכריכה'>
                            {Object.keys(TONES).map(t => (
                                <button
                                    type='button'
                                    key={t}
                                    aria-pressed={tone === t}
                                    aria-label={TONES[t].label}
                                    style={{ background: TONES[t].base }}
                                    onClick={() => { touched(); setTone(t) }}
                                />
                            ))}
                        </div>
                    )}

                    <label className={css.name}>
                        <span>השם על הכריכה</span>
                        <input value={name} maxLength={40} onChange={e => { touched(); setName(e.target.value) }} />
                    </label>
                    <p className={css.note}>{!name.trim() ? 'כתבו שם כדי לשמור' : withPhoto ? 'אפשר לגרור את התמונה על הספר כדי למקם אותה' : 'עם תמונה נפתחים עוד עיצובים'}</p>
                </div>

                <div className={css.foot}>
                    {error && <p className={css.error} role='alert'>{error}</p>}
                    {saved ? (
                        <>
                            <p className={css.done} role='status'>הכריכה נשמרה</p>
                            <button type='button' className={css.save} onClick={onClose}>סגירה</button>
                            <button type='button' className={css.undo} onClick={putBack} disabled={saving}>להחזיר את הכריכה הקודמת</button>
                        </>
                    ) : (
                        <button type='button' className={css.save} onClick={save} disabled={saving || reading || !name.trim() || (withPhoto && !baked.painted)}>
                            {saving ? 'שומרים…' : 'לשמור את הכריכה'}
                        </button>
                    )}
                </div>
            </div>
        </div>
    )
}
