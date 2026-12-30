'use client'

// /manage/[token]/blessings — the book owner reads, fixes and orders the blessings, no login.
//
// Reached from the home of the owner's link (../page.js). The token in the URL is the whole key; every
// read and write goes through /api/manage/[token] on the server (useBlessings), so the browser never
// writes to Firestore. Photos go browser → Storage into this event's folder, and only the URL is sent.
//
// 30.12.2026, after customers said managing the book was not intuitive: one light screen like the
// guest's page. Each blessing shows whole words and three buttons (edit, photo, take out). Editing
// happens in place, with the same count as the guest had. The order is changed in its own mode
// ("שינוי סדר"), so the arrows do not crowd every card. A search finds a blessing by name or word.
// Every book gets this screen (the Numa look of this page is no longer used).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { ArrowDown, ArrowRight, ArrowUp, Check, ImagePlus, Loader2, Pencil, Trash2, Undo2 } from 'lucide-react'
import { frankRuhl, heeboDisplay } from '@/app/fonts'
import BookLoader from '@/components/BookLoader/BookLoader'
import css from '@/components/Simple/simple.module.css'
import { blessForTag } from '@/lib/twins'
import { BLESSING_MAX_CHARS } from '@/lib/blessingLimit'
import { matchesSearch } from '@/lib/manageView'
import useBlessings from './useBlessings'

function rotationOf(e) {
    return ((((Number(e.photoRotation) || 0) % 360) + 360) % 360)
}

function Photo({ entry }) {
    if (!entry.imageUrl) return <div className={css.bNoPhoto}>בלי תמונה</div>
    return (
        <div className={css.bPhoto}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={entry.imageUrl} alt='' loading='lazy' style={{ objectPosition: entry.photoPosition || 'center', transform: `rotate(${rotationOf(entry)}deg)` }} />
        </div>
    )
}

// The box grows with the words, as on the guest's page.
function GrowingText({ value, onChange, max }) {
    const box = useRef(null)
    useEffect(() => {
        if (!box.current) return
        box.current.style.height = 'auto'
        box.current.style.height = `${Math.max(150, box.current.scrollHeight + 2)}px`
    }, [value])
    useEffect(() => { box.current?.focus() }, [])
    return <textarea ref={box} value={value} maxLength={max} onChange={e => onChange(e.target.value.slice(0, max))} />
}

function OrderArrows({ index, total, nudge }) {
    return (
        <div className={css.arrows}>
            <button type='button' className={css.arrow} onClick={() => nudge(index, index - 1)} disabled={index === 0} aria-label='למעלה'><ArrowUp size={18} /></button>
            <button type='button' className={css.arrow} onClick={() => nudge(index, index + 1)} disabled={index === total - 1} aria-label='למטה'><ArrowDown size={18} /></button>
        </div>
    )
}

export default function ManagePage() {
    const { token } = useParams()
    const {
        status, setStatus, wedding, entries, editing, setEditing, busyId, confirmDelete, setConfirmDelete,
        trash, toast, orderState, fileInput, load, nudge, saveOrder, saveEdit, pickPhoto, onPhotoFile,
        restorePhoto, doDelete, undoDelete,
    } = useBlessings(token)
    const [query, setQuery] = useState('')
    const [ordering, setOrdering] = useState(false)
    const [open, setOpen] = useState({})
    const home = `/manage/${encodeURIComponent(token)}`

    const shown = useMemo(
        () => entries.map((entry, index) => ({ entry, index })).filter(({ entry }) => (ordering ? true : entry.kind !== 'blank' && matchesSearch(entry, query))),
        [entries, query, ordering],
    )
    const blessingCount = entries.filter(e => e.kind !== 'blank').length

    if (status === 'loading') return <BookLoader />

    if (status === 'invalid' || status === 'error') {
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
                            <p>לא הצלחנו לטעון את הברכות</p>
                            <button type='button' className={css.primary} onClick={() => { setStatus('loading'); load() }}>לנסות שוב</button>
                        </>
                    )}
                </div>
            </main>
        )
    }

    const editMax = Math.max(BLESSING_MAX_CHARS, editing?.startLength || 0)
    const toggleOrdering = () => {
        setOrdering(v => !v)
        setQuery('')
        setEditing(null)
        setConfirmDelete(null)
    }

    return (
        <main className={`${heeboDisplay.className} ${css.page}`} dir='rtl' style={{ '--serif': frankRuhl.style.fontFamily }}>
            <input ref={fileInput} type='file' accept='image/*' hidden onChange={e => onPhotoFile(e.target.files?.[0])} />

            <div className={css.column}>
                <div className={css.top}>
                    <a className={css.back} href={home}><ArrowRight size={17} aria-hidden='true' />לדף הספר</a>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className={css.logo} src='/brand/logo.svg' alt='Wedding Tales' />
                </div>

                <div className={css.title}>
                    <h1>הברכות והתמונות</h1>
                    <p>{blessingCount === 1 ? 'ברכה אחת' : `${blessingCount} ברכות`}{wedding?.title ? ` בספר של ${wedding.title}` : ''}. כל שינוי נשמר מיד.</p>
                </div>

                {entries.length > 0 && (
                    <div className={css.tools}>
                        {!ordering && (
                            <input
                                className={css.search}
                                type='search'
                                value={query}
                                placeholder='חיפוש לפי שם או מילה'
                                aria-label='חיפוש ברכה'
                                onChange={e => setQuery(e.target.value)}
                            />
                        )}
                        <button
                            type='button'
                            className={`${css.toggle} ${ordering ? css.toggleOn : ''}`}
                            aria-pressed={ordering}
                            onClick={toggleOrdering}
                            style={ordering ? { flex: 1 } : undefined}
                        >
                            {ordering ? 'סיימתי לסדר' : 'שינוי סדר'}
                        </button>
                    </div>
                )}

                {ordering && <p className={css.hint}>זה הסדר שבו הברכות יודפסו. מזיזים עם החיצים, והסדר נשמר לבד.</p>}

                {trash.length > 0 && !ordering && (
                    <div className={css.trash}>
                        <b>הוצאו מהספר</b>
                        {trash.map(item => (
                            <div key={item.entry.id} className={css.trashRow}>
                                <span>{item.entry.name || 'ברכה ללא שם'}</span>
                                <button type='button' onClick={() => undoDelete(item)} disabled={busyId === item.entry.id}>
                                    <Undo2 size={14} aria-hidden='true' /> להחזיר לספר
                                </button>
                            </div>
                        ))}
                    </div>
                )}

                {entries.length === 0 ? (
                    <div className={css.empty}>עוד אין ברכות בספר. כששולחים לאורחים את הקישור, הברכות שלהם מופיעות כאן.</div>
                ) : shown.length === 0 ? (
                    <div className={css.empty}>לא נמצאה ברכה עם &quot;{query}&quot;</div>
                ) : ordering ? (
                    <div className={css.blessings}>
                        {shown.map(({ entry, index }) => (
                            <div key={entry.id} className={css.order}>
                                <span className={css.num}>{index + 1}</span>
                                {entry.kind === 'blank' ? (
                                    <div className={`${css.bBody} ${css.blankRow}`}>עמוד עיצוב</div>
                                ) : (
                                    <>
                                        <Photo entry={entry} />
                                        <div className={css.bBody}>
                                            <b>{entry.name || 'ברכה ללא שם'}</b>
                                            <span>{entry.text}</span>
                                        </div>
                                    </>
                                )}
                                <OrderArrows index={index} total={entries.length} nudge={nudge} />
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className={css.blessings}>
                        {shown.map(({ entry }) => {
                            const busy = busyId === entry.id
                            const tag = blessForTag(wedding, entry.blessFor)
                            const long = (entry.text || '').length > 220

                            if (editing?.id === entry.id) {
                                const used = (editing.text || '').length
                                return (
                                    <div key={entry.id} className={css.blessing}>
                                        <div className={css.edit}>
                                            <label>
                                                שם
                                                <input value={editing.name} onChange={e => setEditing(v => ({ ...v, name: e.target.value }))} />
                                            </label>
                                            <label>
                                                הברכה
                                                <GrowingText value={editing.text} max={editMax} onChange={text => setEditing(v => ({ ...v, text }))} />
                                            </label>
                                            <span className={`${css.count} ${used >= editMax * 0.9 ? css.countNear : ''}`}>{used}/{editMax}</span>
                                        </div>
                                        <div className={css.actions}>
                                            <button type='button' className={`${css.act} ${css.actMain}`} onClick={saveEdit} disabled={busy}>
                                                {busy ? <Loader2 size={15} className='animate-spin' /> : <Check size={15} />} שמירה
                                            </button>
                                            <button type='button' className={css.act} onClick={() => setEditing(null)} disabled={busy}>ביטול</button>
                                        </div>
                                    </div>
                                )
                            }

                            return (
                                <div key={entry.id} className={css.blessing}>
                                    <div className={css.bHead}>
                                        <Photo entry={entry} />
                                        <div className={css.bBody}>
                                            <div className={css.bName}>
                                                <span>{entry.name || 'ברכה ללא שם'}</span>
                                                {tag && <i className={css.tag}>{tag}</i>}
                                            </div>
                                            <p className={`${css.bText} ${long && !open[entry.id] ? css.clamp : ''}`}>{entry.text || 'אין טקסט'}</p>
                                            {long && (
                                                <button type='button' className={css.more} onClick={() => setOpen(o => ({ ...o, [entry.id]: !o[entry.id] }))}>
                                                    {open[entry.id] ? 'פחות' : 'להמשך קריאה'}
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {confirmDelete === entry.id ? (
                                        <div className={css.confirm}>
                                            <b>להוציא את הברכה מהספר? אפשר להחזיר אותה אחר כך.</b>
                                            <button type='button' className={`${css.act} ${css.actDanger}`} onClick={() => doDelete(entry)} disabled={busy}>
                                                {busy ? <Loader2 size={15} className='animate-spin' /> : <Trash2 size={15} />} כן, להוציא
                                            </button>
                                            <button type='button' className={css.act} onClick={() => setConfirmDelete(null)}>לא</button>
                                        </div>
                                    ) : (
                                        <div className={css.actions}>
                                            <button
                                                type='button'
                                                className={css.act}
                                                disabled={busy}
                                                onClick={() => { setConfirmDelete(null); setEditing({ id: entry.id, name: entry.name, text: entry.text, startLength: (entry.text || '').length }) }}
                                            >
                                                <Pencil size={15} /> עריכה
                                            </button>
                                            <button type='button' className={css.act} disabled={busy} onClick={() => pickPhoto(entry.id)}>
                                                {busy ? <Loader2 size={15} className='animate-spin' /> : <ImagePlus size={15} />}
                                                {entry.imageUrl ? 'החלפת תמונה' : 'הוספת תמונה'}
                                            </button>
                                            <button type='button' className={`${css.act} ${css.actDanger}`} disabled={busy} onClick={() => { setEditing(null); setConfirmDelete(entry.id) }}>
                                                <Trash2 size={15} /> הוצאה
                                            </button>
                                        </div>
                                    )}
                                    {entry.photoReplaced && confirmDelete !== entry.id && (
                                        <button type='button' className={css.quiet} style={{ marginTop: -6, marginBottom: 6 }} onClick={() => restorePhoto(entry)} disabled={busy}>
                                            {entry.guestHadPhoto ? 'להחזיר את התמונה המקורית' : 'להסיר את התמונה שהוספתי'}
                                        </button>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                )}

                {!ordering && entries.some(e => e.imageUrl) && (
                    <a className={css.quiet} href={`${home}/photos`}>לראות רק את התמונות</a>
                )}
            </div>

            {(toast || orderState === 'saving' || orderState === 'dirty' || orderState === 'failed') && (
                <div className={css.toast} role='status'>
                    <div className={toast?.kind === 'err' || (!toast && orderState === 'failed') ? css.err : ''}>
                        {toast ? toast.text : orderState === 'failed' ? 'שמירת הסדר נכשלה' : (<><Loader2 size={15} className='animate-spin' /> שומרים את הסדר…</>)}
                        {!toast && orderState === 'failed' && <button type='button' onClick={saveOrder}>לנסות שוב</button>}
                    </div>
                </div>
            )}
        </main>
    )
}
