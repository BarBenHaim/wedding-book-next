'use client'

// The print-orders screen (the route is page.js; `api` is injectable so it can be shown without a sign-in).
// /admin/print-orders: a grid with a card per book (its cover, blessings, day, what it costs to print),
// and a sheet that opens on one card with the details and the order to the supplier, through GoMake's API
// (rules and the supplier's fields: lib/gomake.js, server: api/admin/gomake).
// Nothing leaves for the supplier from here without the order's own number typed back.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, Copy, MessageCircle, MessageSquareText, PackageCheck, Printer, RefreshCw, Send, X } from 'lucide-react'
import { BOOK_TYPES, PAGE_MIN, PAGE_STEP, PRINT_SIZES, sizeLabel, spineMm } from '@/lib/printSpecs'
import { GOMAKE_MESSAGES, GOMAKE_PRODUCTS, estimateBookPages, printCostFor, statusWord } from '@/lib/gomake'
import { STAGES, statusMessage, whatsappUrl } from '@/lib/printStatus'
import { adminApi } from '../ui/api'
import { Band, Page, Panel, Plaque, Sheet } from '../ui/kit'
import k from '../ui/kit.module.css'
import p from './print-orders.module.css'
import g from './event-grid.module.css'
import EventCover from './EventCover'

const EMPTY = {
    weddingId: '', bookType: 'hard', quantity: 1, pages: 40,
    coverPdfUrl: '', internalPagesPdfUrl: '',
    addressCity: '', addressStreet: '', addressHomeNumber: '',
    contactName: '', contactPhone: '', contactMail: '', notes: '', width: '', height: '',
}

// What a customer pays for the printed book, delivery included (the offer today).
const SELL_PRICE = 690
const PAGE_BATCH = 24
const money = value => `${(Math.round(value * 100) / 100).toLocaleString('he-IL')} ₪`

const when = ms => (ms ? new Date(ms).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const tone = status => (status === 'Done' || status === 'Delivered' ? 'good' : status === 'Canceled' ? 'bad' : 'soon')
const KIND = { wedding: 'חתונה', bar_mitzvah: 'בר מצווה', bat_mitzvah: 'בת מצווה', birthday: 'יום הולדת' }
const dayLabel = iso => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' }) : 'בלי תאריך')

// Where a book stands, in one word and a tone, from its orders and its prepared files.
function autoStateOf({ latest, files, blessings }) {
    if (latest?.status === 'sending') return { key: 'ordered', label: 'שליחה שלא נסגרה', tone: 'bad' }
    if (latest?.status === 'created') {
        if (latest.deliveryStatus === 'Delivered') return { key: 'ordered', label: 'נמסר', tone: 'good' }
        return { key: 'ordered', label: `אצל הספק · ${statusWord(latest.productionStatus)}`, tone: 'soon' }
    }
    if (files) return files.expiring ? { key: 'ready', label: 'הקישורים עומדים לפוג', tone: 'bad' } : { key: 'ready', label: 'קבצים מוכנים', tone: 'good' }
    if (blessings === 0) return { key: 'raw', label: 'אין ברכות עדיין', tone: 'none' }
    return { key: 'raw', label: 'טרם הוכן להדפסה', tone: 'none' }
}

// The same, with what the owner marked by hand on top: shipped and arrived win, "ordered" yields to
// a real order at the supplier (which says more). `auto` keeps the unmarked reading, for the menu.
function stateOf({ latest, files, blessings, stage }) {
    const auto = autoStateOf({ latest, files, blessings })
    if (stage === 'delivered') return { key: 'done', label: 'הגיע ללקוח', tone: 'good', auto }
    if (stage === 'shipped') return { key: 'done', label: 'נשלח ללקוח', tone: 'good', auto }
    if (stage === 'ordered' && auto.key !== 'ordered') return { key: 'ordered', label: 'הוזמן להדפסה', tone: 'soon', auto }
    return { ...auto, auto }
}

// The menu of a book's status: the first line reads as the book stands without a mark.
const stageOptions = card => STAGES.map(stage => (stage.id === 'none' ? { id: 'none', label: card.state.auto.label } : stage))
const phoneLabel = phone => (/^9725\d{8}$/.test(phone || '') ? `0${phone.slice(3, 5)}-${phone.slice(5, 8)}-${phone.slice(8)}` : '')

function Field({ id, label, hint, problems, wide, children }) {
    const own = problems?.filter(item => item.field === id) || []
    return (
        <div className={p.field} data-wide={wide || undefined}>
            <label htmlFor={id}>{label}</label>
            {children}
            {hint && <small>{hint}</small>}
            {own.map(item => <span key={item.message} className={p.problem} role='alert'>{item.message}</span>)}
        </div>
    )
}

export default function OrdersScreen({ api = adminApi }) {
    const [data, setData] = useState(null)
    const [error, setError] = useState('')
    const [done, setDone] = useState('')
    const [busy, setBusy] = useState('')
    const [form, setForm] = useState(EMPTY)
    const [review, setReview] = useState(null)
    const [typed, setTyped] = useState('')
    // A test order: the supplier is told not to download the files, and it does not count as the book's order.
    const [isTest, setIsTest] = useState(false)
    const [orderIds, setOrderIds] = useState({})
    const [costDraft, setCostDraft] = useState(null)
    const [files, setFiles] = useState(null)
    const [openId, setOpenId] = useState('')
    const [filter, setFilter] = useState('all')
    const [shown, setShown] = useState(PAGE_BATCH)
    // Where each book stands for the customer, as changed on this screen since the list was read.
    const [stages, setStages] = useState({})
    const [stageBusy, setStageBusy] = useState('')
    const [stageError, setStageError] = useState({ id: '', message: '' })
    // The owner's own wording of the message about the open book (kept only while the facts stay as they were).
    const [draftMessage, setDraftMessage] = useState(null)
    const [copied, setCopied] = useState(false)
    const closeRef = useRef(null)

    const load = useCallback(async () => {
        try {
            setData(await api('/api/admin/gomake', { action: 'list' }))
            setStages({})
            setError('')
        } catch (err) {
            setError(`לא הצלחנו לקרוא את ההזמנות: ${err.message}`)
        }
    }, [api])
    useEffect(() => { load() }, [load])

    const orders = useMemo(() => data?.orders || [], [data])
    const events = useMemo(() => data?.events || [], [data])
    const costs = useMemo(() => data?.costs || { hard: null, soft: null, flat: null }, [data])
    const eventTitle = id => events.find(item => item.id === id)?.title || ''

    // One card per event: what the book is, how long it will be, what it costs to print.
    const cards = useMemo(() => {
        const mineBy = new Map()
        for (const order of orders) mineBy.set(order.weddingId, [...(mineBy.get(order.weddingId) || []), order])
        return events.map(ev => {
            const mine = mineBy.get(ev.id) || []
            const latest = mine.find(o => !o.test && (o.status === 'created' || o.status === 'sending'))
            const prepared = data?.files?.[ev.id] || null
            const bookType = prepared?.bookType || 'hard'
            const pages = prepared?.pages ?? estimateBookPages(ev.blessings)
            const stage = stages[ev.id] ?? ev.stage ?? 'none'
            // The words the owner can send about this book, and the chat that opens with them typed in.
            const message = statusMessage({
                name: ev.firstName, event: ev.title === ev.id ? '' : ev.title, blessings: ev.blessings,
                viewUrl: ev.viewUrl, stage, filesReady: Boolean(prepared && !prepared.expiring),
            })
            return {
                ev, mine, prepared, bookType, pages, stage, message,
                wa: whatsappUrl(ev.phone, message),
                estimated: !prepared,
                cost: printCostFor(costs, bookType, pages),
                state: stateOf({ latest, files: prepared, blessings: ev.blessings, stage }),
            }
        })
    }, [events, orders, data, costs, stages])

    const counts = useMemo(() => ({
        all: cards.length,
        ready: cards.filter(c => c.state.key === 'ready').length,
        ordered: cards.filter(c => c.state.key === 'ordered').length,
        raw: cards.filter(c => c.state.key === 'raw').length,
        done: cards.filter(c => c.state.key === 'done').length,
    }), [cards])
    const visible = cards.filter(c => filter === 'all' || c.state.key === filter)

    const openEvent = useCallback(id => {
        const ev = events.find(item => item.id === id)
        setForm({ ...EMPTY, weddingId: id, pages: estimateBookPages(ev?.blessings) || EMPTY.pages })
        setReview(null)
        setTyped('')
        setFiles(null)
        setDone('')
        setOpenId(id)
    }, [events])
    const closeSheet = useCallback(() => {
        setOpenId('')
        setForm(EMPTY)
        setReview(null)
        setTyped('')
    }, [])

    // The print window ("הכן להזמנת הדפסה") sends us here with ?event=<id>: open that book.
    const asked = useRef(false)
    useEffect(() => {
        if (asked.current || !data) return
        const id = new URLSearchParams(window.location.search).get('event')
        if (id && /^[A-Za-z0-9_-]{4,64}$/.test(id)) {
            asked.current = true
            openEvent(id)
        }
    }, [data, openEvent])

    // The sheet: Escape closes it, the page behind does not scroll, focus starts on the close button.
    useEffect(() => {
        if (!openId) return undefined
        const onKey = event => { if (event.key === 'Escape') closeSheet() }
        document.addEventListener('keydown', onKey)
        const before = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        closeRef.current?.focus()
        return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = before }
    }, [openId, closeSheet])

    // The cover and pages PDFs the print window kept for the open event. When there are
    // some, they decide the two links, the page count and the book type: the server uses
    // them whatever is typed here (this panel gets no links; the preview shows the payload).
    useEffect(() => {
        const id = form.weddingId
        setFiles(null)
        if (!id) return undefined
        let cancelled = false
        api('/api/admin/gomake', { action: 'files', weddingId: id })
            .then(out => {
                if (cancelled) return
                setFiles(out?.files || null)
                if (out?.files) setForm(current => (current.weddingId === id ? { ...current, bookType: out.files.bookType, pages: out.files.pages, ...(out.files.copies ? { quantity: out.files.copies } : {}) } : current))
            })
            .catch(() => { if (!cancelled) setFiles(null) })
        return () => { cancelled = true }
    }, [api, form.weddingId])

    const set = key => event => {
        setForm(current => ({ ...current, [key]: event.target.value }))
        setReview(null)
        setTyped('')
    }

    const call = useCallback(async (label, body) => {
        setBusy(label)
        setError('')
        setDone('')
        try {
            return await api('/api/admin/gomake', body)
        } catch (err) {
            setError(err.message)
            return null
        } finally {
            setBusy('')
        }
    }, [api])

    const check = async () => {
        const body = { action: 'preview', ...form, test: isTest, title: eventTitle(form.weddingId) }
        // The preview of an unfilled form is still useful: it lists what is missing.
        const out = await call('check', body)
        if (out) { setReview(out); setTyped('') }
    }

    const send = async () => {
        const out = await call('send', { action: 'create', ...form, title: eventTitle(form.weddingId), test: isTest, confirm: typed, again: orders.some(o => !o.test && o.weddingId === form.weddingId && o.status === 'created') })
        if (!out) return
        setReview(null)
        setTyped('')
        setDone(out.order.test ? `הזמנת הבדיקה ${out.order.purchaseNumber} נשלחה לספק, עם הקבצים, ומסומנת לא להדפסה.` : `ההזמנה ${out.order.purchaseNumber} נשלחה לספק.`)
        await load()
    }

    // Where the book stands for the customer: shown at once, written on the event (the same marks the
    // customer board keeps), and put back with a word on the card if the server refuses.
    const changeStage = async (id, stage) => {
        const before = cards.find(c => c.ev.id === id)?.stage || 'none'
        if (stage === before) return
        setStages(current => ({ ...current, [id]: stage }))
        setStageBusy(id)
        setStageError({ id: '', message: '' })
        try {
            await api('/api/admin/gomake', { action: 'setStage', weddingId: id, stage })
        } catch (err) {
            setStages(current => ({ ...current, [id]: before }))
            setStageError({ id, message: `הסטטוס לא נשמר: ${err.message}` })
        } finally {
            setStageBusy('')
        }
    }

    const copyMessage = async text => {
        try {
            await navigator.clipboard.writeText(text)
            setCopied(true)
            setTimeout(() => setCopied(false), 2200)
        } catch {
            setError('לא הצלחנו להעתיק. אפשר לסמן את ההודעה ולהעתיק ידנית.')
        }
    }

    const refresh = async id => {
        const out = await call(`refresh-${id}`, { action: 'refresh', id })
        if (out) await load()
    }
    const refreshAll = async () => {
        setBusy('all')
        setError('')
        try {
            for (const order of orders.filter(o => o.status === 'created' && o.orderId)) {
                await api('/api/admin/gomake', { action: 'refresh', id: order.id })
            }
        } catch (err) {
            setError(err.message)
        } finally {
            setBusy('')
            await load()
        }
    }
    const resolve = async (id, exists) => {
        const out = await call(`resolve-${id}`, { action: 'resolve', id, ...(exists ? { orderId: (orderIds[id] || '').trim() } : {}) })
        if (out) await load()
    }

    const realOrders = orders.filter(o => !o.test)
    const totals = {
        all: realOrders.filter(o => o.status === 'created').length,
        making: realOrders.filter(o => o.status === 'created' && o.productionStatus && o.productionStatus !== 'Done').length,
        delivered: realOrders.filter(o => o.deliveryStatus === 'Delivered').length,
        stuck: orders.filter(o => o.status === 'sending').length,
    }
    const problems = review?.problems || []
    const blocked = problems.length > 0

    // The supplier's sheet for the chosen type, the spine for the chosen pages, and our cost.
    const draft = costDraft || Object.fromEntries(Object.entries(costs).map(([key, value]) => [key, { base: value?.base ?? '', step: value?.step ?? '' }]))
    const setDraft = (type, part) => event => setCostDraft({ ...draft, [type]: { ...draft[type], [part]: event.target.value } })
    const saveCosts = async () => {
        const out = await call('costs', { action: 'saveCosts', costs: draft })
        if (!out) return
        setCostDraft(null)
        setDone('מחירי ההדפסה נשמרו.')
        await load()
    }

    const open = cards.find(c => c.ev.id === openId) || null
    // The words shown in the sheet: the ones made from the facts, unless the owner changed them (and the
    // facts have not changed since: a new stage or blessing count writes the message again).
    const openMessage = open ? (draftMessage?.id === open.ev.id && draftMessage.base === open.message ? draftMessage.text : open.message) : ''
    const openWa = open ? whatsappUrl(open.ev.phone, openMessage) : ''
    const typeNow = files?.bookType || form.bookType
    const pagesNow = files?.pages ?? Number(form.pages)
    const costNow = printCostFor(costs, typeNow, pagesNow)
    const priceNow = costs[typeNow]
    const stepsNow = Number.isFinite(pagesNow) ? Math.max(0, Math.ceil((pagesNow - PAGE_MIN) / PAGE_STEP)) : 0
    const spine = spineMm(typeNow, pagesNow)
    const typeInfo = BOOK_TYPES.find(t => t.id === typeNow)
    const sheetRows = PRINT_SIZES.filter(s => s.type === typeNow && s.w === s.h)

    const ordersTable = list => (
        <div className={k.tableBox}>
            <div className={k.scroll}>
                <table className={`${k.table} ${k.dense}`}>
                    <thead><tr><th>אירוע</th><th>הזמנה</th><th>הספר</th><th>מצב</th><th>עודכן</th><th /></tr></thead>
                    <tbody>
                        {list.map(order => (
                            <tr key={order.id} data-tone={order.status === 'sending' ? 'soon' : order.status === 'failed' ? 'bad' : undefined}>
                                <td>{order.title || order.weddingId}<small>{when(order.createdAt)}</small></td>
                                <td>{order.purchaseNumber}{order.test && <span className={p.pill} data-tone='none'>בדיקה</span>}<small className={p.id}>{order.orderNumber ? `ספק: ${order.orderNumber}` : order.orderId || ''}</small></td>
                                {Array.isArray(order.items) && order.items.length > 1 ? (
                                    <td>
                                        {order.items.length} ספרים בהזמנה אחת
                                        {order.items.map((book, i) => (
                                            <small key={book.workName || i}>{`${i + 1}/${order.items.length} ${BOOK_TYPES.find(t => t.id === book.bookType)?.label || book.bookType || ''}${book.size ? ` ${book.size.w}×${book.size.h}` : ''} · ${book.quantity} ${book.quantity === 1 ? 'עותק' : 'עותקים'} · ${book.pages} עמודים${book.workName ? ` · ${book.workName}` : ''}`}</small>
                                        ))}
                                        <small>{order.city}</small>
                                    </td>
                                ) : (
                                    <td>{BOOK_TYPES.find(t => t.id === order.bookType)?.label || order.bookType}<small>{order.quantity} עותקים · {order.pages} עמודים · {order.city}</small></td>
                                )}
                                <td>
                                    {order.status === 'created' && (
                                        <div className={p.states}>
                                            <span className={p.pill} data-tone={tone(order.orderStatusCode)}>הזמנה: {statusWord(order.orderStatusCode)}</span>
                                            <span className={p.pill} data-tone={tone(order.productionStatus)}>ייצור: {statusWord(order.productionStatus)}</span>
                                            <span className={p.pill} data-tone={tone(order.deliveryStatus)}>משלוח: {statusWord(order.deliveryStatus)}</span>
                                        </div>
                                    )}
                                    {order.status === 'sending' && <span className={p.pill} data-tone='soon'>נשלחה ולא חזרה תשובה</span>}
                                    {order.status === 'failed' && <span className={p.pill} data-tone='bad'>{order.error === 'NOT_AT_SUPPLIER' ? 'לא קיימת אצל הספק' : GOMAKE_MESSAGES[order.error] || 'נכשלה'}</span>}
                                </td>
                                <td>{when(order.checkedAt)}</td>
                                <td>
                                    {order.status === 'created' && (
                                        <button type='button' className={`${p.button} ${p.small}`} onClick={() => refresh(order.id)} disabled={Boolean(busy)}>
                                            {busy === `refresh-${order.id}` ? 'בודק…' : 'עדכון מצב'}
                                        </button>
                                    )}
                                    {order.status === 'sending' && (
                                        <div className={p.rowButtons}>
                                            <input dir='ltr' aria-label='מזהה ההזמנה אצל הספק' placeholder='מזהה אצל הספק' value={orderIds[order.id] || ''} onChange={event => setOrderIds(c => ({ ...c, [order.id]: event.target.value }))} style={{ minHeight: 34, padding: '0 8px', borderRadius: 9, border: '1px solid #c9ab76' }} />
                                            <button type='button' className={`${p.button} ${p.small}`} onClick={() => resolve(order.id, true)} disabled={Boolean(busy) || !(orderIds[order.id] || '').trim()}>קיימת אצל הספק</button>
                                            <button type='button' className={`${p.button} ${p.small}`} onClick={() => resolve(order.id, false)} disabled={Boolean(busy)}>לא קיימת</button>
                                        </div>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )

    return (
        <Page>
            <Sheet>
                <Band title='הזמנות דפוס' subtitle='כל הספרים במקום אחד: לוחצים על ספר, רואים מה עולה להדפיס אותו ושולחים לדפוס' />

                {data && !data.configured && <p className={p.note} data-tone='bad' role='alert'>{GOMAKE_MESSAGES.NOT_CONFIGURED}. עד שמגדירים, אפשר למלא ולבדוק הזמנה אבל אי אפשר לשלוח.</p>}
                {error && <p className={k.error} role='alert'>{error}</p>}
                {done && !openId && <p className={p.note} data-tone='good' role='status'>{done}</p>}

                <div className={k.figures} style={{ marginTop: 0 }}>
                    <Plaque value={totals.all} label='הזמנות אצל הספק' Icon={Printer} />
                    <Plaque value={totals.making} label='בייצור' Icon={PackageCheck} />
                    <Plaque value={totals.delivered} label='נמסרו' />
                    <Plaque value={totals.stuck} label='שליחה שלא נסגרה' />
                </div>

                <div className={g.toolbar}>
                    <div className={g.chips} role='group' aria-label='סינון הספרים'>
                        {[['all', 'הכול'], ['raw', 'טרם הוכנו'], ['ready', 'קבצים מוכנים'], ['ordered', 'הוזמנו'], ['done', 'נשלחו והגיעו']].map(([key, label]) => (
                            <button key={key} type='button' className={g.chip} aria-pressed={filter === key} onClick={() => { setFilter(key); setShown(PAGE_BATCH) }}>
                                {label}<b>{counts[key]}</b>
                            </button>
                        ))}
                    </div>
                    <p className={g.hint}>עלות ההדפסה בכל כרטיס מחושבת לפי מספר העמודים. עד שהקבצים מוכנים היא הערכה.</p>
                </div>

                {!data && !error && <p className={k.unread}>טוען…</p>}
                {data && visible.length === 0 && <p className={k.unread}>אין כאן ספרים.</p>}
                <div className={g.grid}>
                    {visible.slice(0, shown).map(card => (
                        <article key={card.ev.id} className={g.card}>
                            <button type='button' className={g.open} onClick={() => openEvent(card.ev.id)} aria-label={`פתיחת הספר של ${card.ev.title}`}>
                                <EventCover cover={card.ev.cover} title={card.ev.title} />
                                <span>
                                    <b className={g.name}>{card.ev.title}</b>
                                    <span className={g.kind}>{KIND[card.ev.eventType] || 'אירוע'}</span>
                                </span>
                                <span className={g.facts}>
                                    <span><MessageCircle size={15} aria-hidden='true' />{card.ev.blessings ?? '—'} ברכות</span>
                                    <span><CalendarDays size={15} aria-hidden='true' />{dayLabel(card.ev.date)}</span>
                                </span>
                            </button>
                            <select className={`${p.pill} ${g.stageSelect}`} data-tone={card.state.tone === 'none' ? undefined : card.state.tone}
                                value={card.stage} disabled={stageBusy === card.ev.id} onChange={event => changeStage(card.ev.id, event.target.value)}
                                aria-label={`סטטוס הספר של ${card.ev.title}`}>
                                {stageOptions(card).map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                            </select>
                            {stageError.id === card.ev.id && <small className={g.cardError} role='alert'>{stageError.message}</small>}
                            <span className={g.cost} data-empty={card.cost == null || undefined}>
                                {card.cost == null
                                    ? 'עלות הדפסה: לא הוזן מחיר'
                                    : <>עלות הדפסה {card.estimated ? 'כ-' : ''}{money(card.cost)}<small>{card.pages} עמודים{card.estimated ? ' (הערכה)' : ''} · {BOOK_TYPES.find(t => t.id === card.bookType)?.label}</small></>}
                            </span>
                            {card.wa
                                ? <a className={g.wa} href={card.wa} target='_blank' rel='noopener noreferrer' aria-label={`הודעת וואטסאפ על הספר של ${card.ev.title}`}><MessageSquareText size={17} aria-hidden='true' />הודעה בוואטסאפ</a>
                                : <span className={g.wa} data-off title='אין מספר נייד תקין לאירוע הזה'><MessageSquareText size={17} aria-hidden='true' />אין מספר נייד</span>}
                        </article>
                    ))}
                </div>
                {visible.length > shown && (
                    <div className={g.more}>
                        <button type='button' className={p.button} onClick={() => setShown(n => n + PAGE_BATCH)}>עוד ספרים ({visible.length - shown})</button>
                    </div>
                )}

                <Panel title='מחירון הדפוס' Icon={Printer}>
                    <p className={p.note} data-tone='soon'>המחיר ניתן לכל סוג ספר ל־{PAGE_MIN} עמודים, ועוד תוספת לכל {PAGE_STEP} עמודים. הספר שאנחנו מוכרים הוא 22×22 ואינו בהצעה של הספק. הקרוב אליו 20×20, והמחיר כאן הוא של 20×20.</p>
                    <div className={g.rate}>
                        {BOOK_TYPES.map(type => (
                            <div key={type.id} className={g.rateRow}>
                                <h4>{type.label}</h4>
                                <div className={g.pair}>
                                    <Field id={`cost-${type.id}-base`} label={`ל-${PAGE_MIN} עמודים (₪)`}>
                                        <input id={`cost-${type.id}-base`} type='number' min='0' step='0.1' inputMode='decimal' value={draft[type.id].base} placeholder='לא הוזן'
                                            onChange={setDraft(type.id, 'base')} />
                                    </Field>
                                    <Field id={`cost-${type.id}-step`} label={`לכל ${PAGE_STEP} נוספים (₪)`}>
                                        <input id={`cost-${type.id}-step`} type='number' min='0' step='0.1' inputMode='decimal' value={draft[type.id].step} placeholder='0'
                                            onChange={setDraft(type.id, 'step')} />
                                    </Field>
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className={p.actions}>
                        <button type='button' className={p.button} onClick={saveCosts} disabled={Boolean(busy) || !costDraft}>
                            {busy === 'costs' ? 'שומר…' : 'שמירת המחירון'}
                        </button>
                        <small>המחירים נשמרים אצלנו בלבד, לא בקוד, ובלי מע"מ אם כך ההצעה.</small>
                    </div>
                </Panel>

                <Panel title='כל ההזמנות' Icon={Printer}
                    aside={<button type='button' className={`${p.button} ${p.small}`} onClick={refreshAll} disabled={Boolean(busy) || !totals.all}><RefreshCw size={15} aria-hidden='true' />{busy === 'all' ? 'מעדכן…' : 'עדכון מצב לכולן'}</button>}>
                    {!data && !error && <p className={k.unread}>טוען…</p>}
                    {data && orders.length === 0 && <p className={k.unread}>עוד לא נשלחה אף הזמנה.</p>}
                    {orders.length > 0 && ordersTable(orders)}
                </Panel>
            </Sheet>

            {open && (
                <div className={g.veil} onMouseDown={event => { if (event.target === event.currentTarget) closeSheet() }}>
                    <div className={g.sheet} role='dialog' aria-modal='true' aria-labelledby='sheet-title'>
                        <button type='button' ref={closeRef} className={g.close} onClick={closeSheet} aria-label='סגירה'><X size={20} aria-hidden='true' /></button>

                        <div className={g.head}>
                            <EventCover cover={open.ev.cover} title={open.ev.title} />
                            <div>
                                <h2 id='sheet-title'>{open.ev.title}</h2>
                                <span className={g.kind}>{KIND[open.ev.eventType] || 'אירוע'}{open.ev.paid ? '' : ' · עוד לא שילם'}</span>
                                <div className={g.facts}>
                                    <span><MessageCircle size={17} aria-hidden='true' />{open.ev.blessings ?? '—'} ברכות</span>
                                    <span><CalendarDays size={17} aria-hidden='true' />{dayLabel(open.ev.date)}</span>
                                </div>
                                <span className={p.pill} data-tone={open.state.tone === 'none' ? undefined : open.state.tone}>{open.state.label}</span>
                            </div>
                        </div>

                        {error && <p className={k.error} role='alert'>{error}</p>}
                        {done && <p className={p.note} data-tone='good' role='status'>{done}</p>}

                        <div className={g.body}>
                            <section className={g.block} aria-labelledby='stage-title'>
                                <h3 id='stage-title'>איפה הספר עומד</h3>
                                <div className={g.stages} role='group' aria-label='סטטוס הספר'>
                                    {STAGES.map(stage => (
                                        <button key={stage.id} type='button' className={g.stage} aria-pressed={open.stage === stage.id}
                                            disabled={stageBusy === open.ev.id} onClick={() => changeStage(open.ev.id, stage.id)}>
                                            {stage.id === 'none' ? open.state.auto.label : stage.label}
                                        </button>
                                    ))}
                                </div>
                                {stageError.id === open.ev.id && <p className={p.note} data-tone='bad' role='alert'>{stageError.message}</p>}
                                <small className={g.fine}>זה מה שאתה מסמן בעצמך, והוא נשמר גם בלוח הלקוחות (הוזמן, נשלח, הגיע). שום דבר לא נשלח ללקוח או לספק מכאן.</small>
                            </section>

                            <section className={g.block} aria-labelledby='message-title'>
                                <h3 id='message-title'><MessageSquareText size={19} aria-hidden='true' />הודעה ללקוח</h3>
                                <p className={g.sum}>
                                    {open.ev.phone
                                        ? <>הודעה על הספר של {open.ev.firstName || open.ev.title}, למספר <span dir='ltr'>{phoneLabel(open.ev.phone)}</span>. אפשר לערוך אותה לפני הפתיחה.</>
                                        : 'אין מספר נייד תקין לאירוע הזה, אז אי אפשר לפתוח שיחה. אפשר להעתיק את ההודעה ולשלוח בעצמך.'}
                                </p>
                                <textarea className={g.message} rows={7} value={openMessage} aria-label='נוסח ההודעה ללקוח'
                                    onChange={event => setDraftMessage({ id: open.ev.id, base: open.message, text: event.target.value })} />
                                <div className={p.actions}>
                                    {openWa
                                        ? <a className={`${p.button} ${g.waButton}`} data-primary href={openWa} target='_blank' rel='noopener noreferrer'><MessageSquareText size={18} aria-hidden='true' />פתיחה בוואטסאפ</a>
                                        : <span className={`${p.button} ${g.waButton}`} aria-disabled='true' data-off><MessageSquareText size={18} aria-hidden='true' />אין מספר נייד</span>}
                                    <button type='button' className={p.button} onClick={() => copyMessage(openMessage)}>
                                        {copied ? <Check size={18} aria-hidden='true' /> : <Copy size={18} aria-hidden='true' />}{copied ? 'הועתק' : 'העתקת ההודעה'}
                                    </button>
                                    {draftMessage?.id === open.ev.id && draftMessage.base === open.message && (
                                        <button type='button' className={`${p.button} ${p.small}`} onClick={() => setDraftMessage(null)}>החזרת הנוסח המקורי</button>
                                    )}
                                </div>
                                <small className={g.fine}>ההודעה נפתחת בוואטסאפ עם הטקסט מוכן, ואתה שולח אותה בעצמך. כשהסטטוס או מספר הברכות משתנים היא נכתבת מחדש.</small>
                            </section>
                            <section className={g.block} aria-labelledby='cost-title'>
                                <h3 id='cost-title'>מה עולה להדפיס אותו</h3>
                                {costNow == null ? (
                                    <p className={g.sum}>{priceNow ? 'אי אפשר לחשב: חסר מספר עמודים תקין.' : `עוד לא הוזן מחיר ל${typeInfo?.label || 'סוג הספר'}. אפשר להזין אותו במחירון, למטה בעמוד.`}</p>
                                ) : (
                                    <>
                                        <div className={g.big}>{money(costNow)}</div>
                                        <p className={g.sum}>
                                            {money(priceNow.base)} ל־{PAGE_MIN} עמודים{stepsNow > 0 ? ` + ${stepsNow} × ${money(priceNow.step)} על ${pagesNow - PAGE_MIN} עמודים נוספים` : ''}
                                            {!files && ' · לפי הערכה של מספר העמודים'}
                                            <br />
                                            נשאר מהמחיר שהלקוח משלם ({money(SELL_PRICE)}): {money(SELL_PRICE - costNow)} ({Math.round(((SELL_PRICE - costNow) / SELL_PRICE) * 100)}%), לפני משלוח, פרסום ותפעול.
                                        </p>
                                    </>
                                )}
                                <dl className={p.facts}>
                                    <div><dt>סוג הספר</dt><dd>{typeInfo?.label} · קוד מוצר {GOMAKE_PRODUCTS[typeNow]}</dd></div>
                                    <div><dt>עמודים</dt><dd>{Number.isFinite(pagesNow) ? pagesNow : '—'}{files ? '' : ' (הערכה)'}</dd></div>
                                    <div><dt>עובי שדרה</dt><dd>{spine ? `${spine} מ"מ` : 'לא מיוצר באורך הזה'}</dd></div>
                                </dl>
                                <details style={{ marginTop: 10 }}>
                                    <summary style={{ cursor: 'pointer', fontWeight: 800 }}>מידות הספק ל{typeInfo?.label}</summary>
                                    <div className={k.tableBox}>
                                        <div className={k.scroll}>
                                            <table className={`${k.table} ${k.dense}`}>
                                                <thead><tr><th>גודל הספר</th><th>כריכה (קנבס)</th><th>עמוד</th><th>כפולה</th></tr></thead>
                                                <tbody>
                                                    {sheetRows.map(s => (
                                                        <tr key={`${s.w}x${s.h}`}>
                                                            <td>{sizeLabel(s)} ס"מ</td>
                                                            <td>{s.cover[0]} × {s.cover[1]}</td>
                                                            <td>{s.page[0]} × {s.page[1]}</td>
                                                            <td>{s.spread[0]} × {s.spread[1]}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                </details>
                            </section>

                            <section className={g.block} aria-labelledby='files-title'>
                                <h3 id='files-title'>הקבצים להדפסה</h3>
                                {files ? (
                                    <>
                                        <p className={p.note} data-tone={files.expiring ? 'bad' : 'good'} role='status'>
                                            {files.expiring
                                                ? 'הקישורים לקבצים של האירוע הזה עומדים לפוג. צריך להכין את הקבצים מחדש בחלון "הכן ספר להדפסה".'
                                                : 'הקבצים מוכנים: כריכה ועמודים, כל אחד קישור משלנו שהספק יכול לפתוח.'}
                                        </p>
                                        <dl className={p.facts}>
                                            <div><dt>הוכנו</dt><dd>{files.sentAt ? new Date(files.sentAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</dd></div>
                                            <div><dt>הספר</dt><dd>{BOOK_TYPES.find(t => t.id === files.bookType)?.label} · {files.pages} עמודים · בקובץ העמודים: {files.unit === 'spreads' ? 'כפולות' : 'עמודים בודדים'}</dd></div>
                                            {files.orderNumber && <div><dt>מספר הזמנה אצלנו (בסימון ובשמות הקבצים)</dt><dd>{files.orderNumber} · {files.copies} עותקים</dd></div>}
                                            {files.total > 1 && (
                                                <div>
                                                    <dt>ספרים בהזמנה הזאת</dt>
                                                    <dd>
                                                        {(files.items || []).map(b => `${b.item}/${files.total} ${BOOK_TYPES.find(t => t.id === b.bookType)?.label || ''}${b.size ? ` ${b.size.w}×${b.size.h}` : ''}`).join(' · ')}
                                                        {files.complete ? '' : ` · חסרים ${files.total - (files.items || []).length}: להכין אותם מחלון ההדפסה`}
                                                    </dd>
                                                </div>
                                            )}
                                            {!files.orderNumber && <div><dt>סימון הספק</dt><dd>אין סימון בקבצים האלה: להכין אותם מחדש מחלון ההדפסה</dd></div>}
                                            <div><dt>קובץ הכריכה נפתח</dt><dd>{files.cover.downloads ? `${files.cover.downloads} פעמים` : 'עדיין לא'}</dd></div>
                                            <div><dt>קובץ העמודים נפתח</dt><dd>{files.interior.downloads ? `${files.interior.downloads} פעמים` : 'עדיין לא'}</dd></div>
                                        </dl>
                                    </>
                                ) : (
                                    <p className={p.note} data-tone='bad'>לאירוע הזה אין קבצים מוכנים. אפשר להכין אותם בחלון "הכן ספר להדפסה" בעמוד האירוע (הכפתור "הכן להזמנת הדפסה"), או להדביק כאן קישורי https לשני קבצי PDF.</p>
                                )}
                            </section>

                            <section className={g.block} aria-labelledby='order-title'>
                                <h3 id='order-title'><Send size={19} aria-hidden='true' />הזמנה לדפוס</h3>
                                <div className={p.form}>
                                    <div className={p.field} data-wide>
                                        <span className={p.legend}>סוג הספר</span>
                                        <div className={p.types}>
                                            {BOOK_TYPES.map(type => (
                                                <button key={type.id} type='button' className={p.type} aria-pressed={form.bookType === type.id} disabled={Boolean(files)}
                                                    onClick={() => { setForm(c => ({ ...c, bookType: type.id })); setReview(null); setTyped('') }}>
                                                    <b>{type.label}</b>
                                                    <span>{type.blurb}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <Field id='quantity' label='כמה עותקים' hint={files?.copies ? 'לפי הסימון שמודפס בקבצים' : undefined} problems={problems}>
                                        <input id='quantity' type='number' min='1' value={form.quantity} onChange={set('quantity')} readOnly={Boolean(files?.copies)} />
                                    </Field>
                                    <Field id='pages' label='מספר עמודים' hint={files ? 'לפי הקובץ שהוכן' : 'בקפיצות של 4, מ-24'} problems={problems}>
                                        <input id='pages' type='number' min='24' step='4' value={form.pages} onChange={set('pages')} readOnly={Boolean(files)} />
                                    </Field>

                                    {!files && (
                                        <>
                                            <Field id='coverPdfUrl' label='קישור לקובץ הכריכה (PDF)' problems={problems} wide hint='כתובת https שהספק יכול להוריד, פתוחה עד שההזמנה מעובדת'>
                                                <input id='coverPdfUrl' dir='ltr' value={form.coverPdfUrl} onChange={set('coverPdfUrl')} placeholder='https://…/cover.pdf' />
                                            </Field>
                                            <Field id='internalPagesPdfUrl' label='קישור לקובץ העמודים (PDF)' problems={problems} wide>
                                                <input id='internalPagesPdfUrl' dir='ltr' value={form.internalPagesPdfUrl} onChange={set('internalPagesPdfUrl')} placeholder='https://…/interior.pdf' />
                                            </Field>
                                        </>
                                    )}

                                    <Field id='addressCity' label='עיר למשלוח' problems={problems}>
                                        <input id='addressCity' value={form.addressCity} onChange={set('addressCity')} />
                                    </Field>
                                    <Field id='addressStreet' label='רחוב' problems={problems}>
                                        <input id='addressStreet' value={form.addressStreet} onChange={set('addressStreet')} />
                                    </Field>
                                    <Field id='addressHomeNumber' label='מספר בית' problems={problems}>
                                        <input id='addressHomeNumber' value={form.addressHomeNumber} onChange={set('addressHomeNumber')} />
                                    </Field>

                                    <Field id='contactName' label='איש קשר לקבלת הספר' problems={problems}>
                                        <input id='contactName' value={form.contactName} onChange={set('contactName')} />
                                    </Field>
                                    <Field id='contactPhone' label='טלפון' problems={problems}>
                                        <input id='contactPhone' dir='ltr' value={form.contactPhone} onChange={set('contactPhone')} />
                                    </Field>
                                    <Field id='contactMail' label='מייל (לא חובה)' problems={problems}>
                                        <input id='contactMail' dir='ltr' value={form.contactMail} onChange={set('contactMail')} />
                                    </Field>

                                    <Field id='width' label='רוחב (לא חובה)' problems={problems} hint='רק אם הספק מבקש. היחידה עוד לא ידועה'>
                                        <input id='width' type='number' value={form.width} onChange={set('width')} />
                                    </Field>
                                    <Field id='height' label='גובה (לא חובה)' problems={problems}>
                                        <input id='height' type='number' value={form.height} onChange={set('height')} />
                                    </Field>
                                    <Field id='notes' label='הערות לספק' wide problems={problems}>
                                        <textarea id='notes' value={form.notes} onChange={set('notes')} />
                                    </Field>
                                </div>

                                <label className={p.note} style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                                    <input type='checkbox' checked={isTest} onChange={event => { setIsTest(event.target.checked); setReview(null); setTyped('') }} />
                                    <span>הזמנת בדיקה: נשלחת לספק עם כל הנתונים והקבצים, מסומנת לא להדפיס ולא לחייב, ולא נחשבת כהזמנה של הספר</span>
                                </label>
                                <div className={p.actions}>
                                    <button type='button' className={p.button} data-primary onClick={check} disabled={Boolean(busy)}>
                                        {busy === 'check' ? 'בודק…' : 'בדיקה לפני שליחה'}
                                    </button>
                                    <small>הבדיקה לא שולחת כלום לספק.</small>
                                </div>

                                {review && (
                                    <div className={p.review}>
                                        {blocked
                                            ? <p className={p.note} data-tone='bad' role='alert'>חסר או שגוי: {problems.map(item => item.message).join(' · ')}</p>
                                            : <p className={p.note} data-tone='good' role='status'>הכול תקין. זה מה שיישלח לספק:</p>}
                                        <dl className={p.facts}>
                                            <div><dt>מספר הזמנה אצלנו</dt><dd>{review.purchaseNumber}</dd></div>
                                            <div><dt>סוג וכמות</dt><dd>{BOOK_TYPES.find(t => t.id === (review.files?.bookType || form.bookType))?.label} · {form.quantity} · {review.files?.pages || form.pages} עמודים</dd></div>
                                            <div><dt>משלוח</dt><dd>{[form.addressStreet, form.addressHomeNumber, form.addressCity].filter(Boolean).join(' ') || '—'}</dd></div>
                                            <div><dt>איש קשר</dt><dd>{form.contactName || '—'} {form.contactPhone}</dd></div>
                                        </dl>
                                        {review.previous.length > 0 && (
                                            <p className={p.note} data-tone='bad'>לאירוע הזה כבר יש {review.previous.length} שליחות: {review.previous.map(item => item.purchaseNumber).join(', ')}. השליחה הבאה היא הזמנה נוספת.</p>
                                        )}
                                        <pre className={p.json}>{JSON.stringify(review.payload, null, 2)}</pre>
                                        {!blocked && (
                                            <div className={p.confirm}>
                                                <p>{review.test ? 'זו הזמנת בדיקה: היא תיווצר אצל הספק עם הקבצים, ואי אפשר לבטל אותה מכאן. כדאי להודיע להם שזו בדיקה ולא להדפיס.' : 'זו הזמנה אמיתית אצל הספק ואי אפשר לבטל אותה מכאן.'} כדי לשלוח, מקלידים את מספר ההזמנה: <code>{review.purchaseNumber}</code></p>
                                                <input dir='ltr' value={typed} onChange={event => setTyped(event.target.value)} aria-label='מספר ההזמנה לאישור' style={{ minHeight: 42, padding: '0 12px', fontSize: 16, borderRadius: 11, border: '1px solid #c9ab76' }} />
                                                <div className={p.actions}>
                                                    <button type='button' className={p.button} data-danger onClick={send} disabled={Boolean(busy) || typed.trim() !== review.purchaseNumber || !data?.configured || Boolean(review.files?.expiring)}>
                                                        {busy === 'send' ? 'שולח…' : review.test ? 'שלח הזמנת בדיקה' : 'שלח לדפוס'}
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </section>

                            {open.mine.length > 0 && (
                                <section className={g.block} aria-labelledby='orders-title'>
                                    <h3 id='orders-title'>ההזמנות של הספר הזה</h3>
                                    {ordersTable(open.mine)}
                                </section>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </Page>
    )
}
