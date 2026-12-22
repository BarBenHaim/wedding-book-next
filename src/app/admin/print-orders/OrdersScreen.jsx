'use client'

// The print-orders screen (the route is page.js; `api` is injectable so it can be shown without a sign-in).
// /admin/print-orders: orders of printed books at the supplier, through GoMake's API
// (rules and the supplier's fields: lib/gomake.js, server: api/admin/gomake).
// Nothing leaves for the supplier from here without the order's own number typed back.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { PackageCheck, Printer, RefreshCw, Send } from 'lucide-react'
import { BOOK_TYPES, PRINT_SIZES, sizeLabel, spineMm } from '@/lib/printSpecs'
import { GOMAKE_MESSAGES, GOMAKE_PRODUCTS, statusWord } from '@/lib/gomake'
import { adminApi } from '../ui/api'
import { Band, Page, Panel, Plaque, Sheet } from '../ui/kit'
import k from '../ui/kit.module.css'
import p from './print-orders.module.css'

const EMPTY = {
    weddingId: '', bookType: 'hard', quantity: 1, pages: 40,
    coverPdfUrl: '', internalPagesPdfUrl: '',
    addressCity: '', addressStreet: '', addressHomeNumber: '',
    contactName: '', contactPhone: '', contactMail: '', notes: '', width: '', height: '',
}

// What a customer pays for the printed book, delivery included (the offer today).
const SELL_PRICE = 690
const money = value => `${Math.round(value).toLocaleString('he-IL')} ₪`

const when = ms => (ms ? new Date(ms).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const tone = status => (status === 'Done' || status === 'Delivered' ? 'good' : status === 'Canceled' ? 'bad' : 'soon')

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
    const [orderIds, setOrderIds] = useState({})
    const [costDraft, setCostDraft] = useState(null)
    const [files, setFiles] = useState(null)

    const load = useCallback(async () => {
        try {
            setData(await api('/api/admin/gomake', { action: 'list' }))
            setError('')
        } catch (err) {
            setError(`לא הצלחנו לקרוא את ההזמנות: ${err.message}`)
        }
    }, [api])
    useEffect(() => { load() }, [load])

    // The print window ("הכן להזמנת הדפסה") sends us here with ?event=<id>.
    useEffect(() => {
        const id = new URLSearchParams(window.location.search).get('event')
        if (id && /^[A-Za-z0-9_-]{6,64}$/.test(id)) setForm(current => (current.weddingId ? current : { ...current, weddingId: id }))
    }, [])

    // The cover and pages PDFs the print window kept for the chosen event. When there are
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
                if (out?.files) setForm(current => (current.weddingId === id ? { ...current, bookType: out.files.bookType, pages: out.files.pages } : current))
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

    const orders = useMemo(() => data?.orders || [], [data])
    const events = data?.events || []
    const eventTitle = id => events.find(item => item.id === id)?.title || ''

    const check = async () => {
        const body = { action: 'preview', ...form, title: eventTitle(form.weddingId) }
        // The preview of an unfilled form is still useful: it lists what is missing.
        const out = await call('check', body)
        if (out) { setReview(out); setTyped('') }
    }

    const send = async () => {
        const out = await call('send', { action: 'create', ...form, title: eventTitle(form.weddingId), confirm: typed, again: orders.some(o => o.weddingId === form.weddingId && o.status === 'created') })
        if (!out) return
        setReview(null)
        setTyped('')
        setDone(`ההזמנה ${out.order.purchaseNumber} נשלחה לספק.`)
        await load()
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

    const counts = {
        all: orders.filter(o => o.status === 'created').length,
        making: orders.filter(o => o.status === 'created' && o.productionStatus && o.productionStatus !== 'Done').length,
        delivered: orders.filter(o => o.deliveryStatus === 'Delivered').length,
        stuck: orders.filter(o => o.status === 'sending').length,
    }
    const problems = review?.problems || []
    const blocked = problems.length > 0

    // The supplier's sheet for the chosen type, the spine for the chosen pages, and our cost.
    const costs = data?.costs || { hard: null, soft: null, flat: null }
    const draft = costDraft || Object.fromEntries(Object.entries(costs).map(([key, value]) => [key, value ?? '']))
    const sheetRows = PRINT_SIZES.filter(s => s.type === form.bookType && s.w === s.h)
    const pagesNow = Number(form.pages)
    const spine = spineMm(form.bookType, pagesNow)
    const typeNow = BOOK_TYPES.find(t => t.id === form.bookType)
    const costNow = costs[form.bookType]
    const saveCosts = async () => {
        const out = await call('costs', { action: 'saveCosts', costs: draft })
        if (!out) return
        setCostDraft(null)
        setDone('מחירי ההדפסה נשמרו.')
        await load()
    }

    return (
        <Page>
            <Sheet>
                <Band title='הזמנות דפוס' subtitle='שולחים ספר לדפוס ועוקבים אחריו אצל הספק, בלי לצאת מהמערכת' />

                {data && !data.configured && <p className={p.note} data-tone='bad' role='alert'>{GOMAKE_MESSAGES.NOT_CONFIGURED}. עד שמגדירים, אפשר למלא ולבדוק הזמנה אבל אי אפשר לשלוח.</p>}
                {error && <p className={k.error} role='alert'>{error}</p>}
                {done && <p className={p.note} data-tone='good' role='status'>{done}</p>}

                <div className={k.figures} style={{ marginTop: 0 }}>
                    <Plaque value={counts.all} label='הזמנות אצל הספק' Icon={Printer} />
                    <Plaque value={counts.making} label='בייצור' Icon={PackageCheck} />
                    <Plaque value={counts.delivered} label='נמסרו' />
                    <Plaque value={counts.stuck} label='שליחה שלא נסגרה' />
                </div>

                <Panel title='מפרט הספק ומחיר' Icon={Printer}>
                    <p className={p.note} data-tone='soon'>הספר שאנחנו מוכרים הוא 22×22 ואינו בגיליון של הספק. הקרוב אליו 20×20. כדאי לאשר מולו לפני הזמנה אמיתית.</p>
                    <dl className={p.facts}>
                        <div><dt>סוג הספר</dt><dd>{typeNow?.label} · קוד מוצר {GOMAKE_PRODUCTS[form.bookType]}</dd></div>
                        <div><dt>עובי שדרה ל-{Number.isFinite(pagesNow) ? pagesNow : '—'} עמודים</dt><dd>{spine ? `${spine} מ"מ` : 'לא מיוצר באורך הזה'}</dd></div>
                        <div><dt>מחיר מכירה ללקוח</dt><dd>{money(SELL_PRICE)}, כולל משלוח</dd></div>
                        <div><dt>עלות ההדפסה לעותק</dt><dd>{costNow == null ? 'עוד לא הוזנה' : money(costNow)}</dd></div>
                        <div><dt>נשאר מהמחיר</dt><dd>{costNow == null ? '—' : `${money(SELL_PRICE - costNow)} (${Math.round(((SELL_PRICE - costNow) / SELL_PRICE) * 100)}%), לפני פרסום ותפעול`}</dd></div>
                    </dl>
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
                    <div className={p.form} style={{ marginTop: 14 }}>
                        {BOOK_TYPES.map(type => (
                            <Field key={type.id} id={`cost-${type.id}`} label={`עלות הדפסה: ${type.label} (₪)`} hint={type.id === 'hard' ? 'המחיר שהספק נותן לעותק אחד, לפי הצעה שלו' : undefined}>
                                <input id={`cost-${type.id}`} type='number' min='0' step='1' inputMode='decimal' value={draft[type.id]} placeholder='עוד לא ידוע'
                                    onChange={event => setCostDraft({ ...draft, [type.id]: event.target.value })} />
                            </Field>
                        ))}
                    </div>
                    <div className={p.actions}>
                        <button type='button' className={p.button} onClick={saveCosts} disabled={Boolean(busy) || !costDraft}>
                            {busy === 'costs' ? 'שומר…' : 'שמירת מחירי הדפוס'}
                        </button>
                        <small>בגיליונות של הספק יש רק מידות ועובי שדרה. את המחיר מזינים כשמקבלים אותו.</small>
                    </div>
                </Panel>

                <Panel title='הזמנה חדשה' Icon={Send}>
                    <div className={p.form}>
                        <Field id='weddingId' label='האירוע' problems={problems} wide>
                            <select id='weddingId' value={form.weddingId} onChange={set('weddingId')} aria-invalid={problems.some(i => i.field === 'weddingId') || undefined}>
                                <option value=''>בוחרים אירוע…</option>
                                {data && form.weddingId && !events.some(item => item.id === form.weddingId) && <option value={form.weddingId}>{form.weddingId}</option>}
                                {events.map(item => <option key={item.id} value={item.id}>{item.title}{item.paid ? '' : ' (לא שילם)'}</option>)}
                            </select>
                        </Field>

                        {form.weddingId && (
                            <div className={p.field} data-wide>
                                {files ? (
                                    <>
                                        <p className={p.note} data-tone={files.expiring ? 'bad' : 'good'} role='status'>
                                            {files.expiring
                                                ? 'הקישורים לקבצים של האירוע הזה עומדים לפוג. צריך להכין את הקבצים מחדש בחלון "הכן ספר להדפסה".'
                                                : 'הקבצים של האירוע הזה מוכנים: כריכה ועמודים, כל אחד קישור משלנו שהספק יכול לפתוח.'}
                                        </p>
                                        <dl className={p.facts}>
                                            <div><dt>הוכנו</dt><dd>{files.sentAt ? new Date(files.sentAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</dd></div>
                                            <div><dt>הספר</dt><dd>{BOOK_TYPES.find(t => t.id === files.bookType)?.label} · {files.pages} עמודים · בקובץ העמודים: {files.unit === 'spreads' ? 'כפולות' : 'עמודים בודדים'}</dd></div>
                                            <div><dt>קובץ הכריכה נפתח</dt><dd>{files.cover.downloads ? `${files.cover.downloads} פעמים` : 'עדיין לא'}</dd></div>
                                            <div><dt>קובץ העמודים נפתח</dt><dd>{files.interior.downloads ? `${files.interior.downloads} פעמים` : 'עדיין לא'}</dd></div>
                                        </dl>
                                    </>
                                ) : (
                                    <p className={p.note} data-tone='bad'>לאירוע הזה אין קבצים מוכנים. אפשר להכין אותם בחלון "הכן ספר להדפסה" בעמוד האירוע (הכפתור "הכן להזמנת הדפסה"), או להדביק כאן קישורי https לשני קבצי PDF.</p>
                                )}
                            </div>
                        )}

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

                        <Field id='quantity' label='כמה עותקים' problems={problems}>
                            <input id='quantity' type='number' min='1' value={form.quantity} onChange={set('quantity')} />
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
                                    <p>זו הזמנה אמיתית אצל הספק ואי אפשר לבטל אותה מכאן. כדי לשלוח, מקלידים את מספר ההזמנה: <code>{review.purchaseNumber}</code></p>
                                    <input dir='ltr' value={typed} onChange={event => setTyped(event.target.value)} aria-label='מספר ההזמנה לאישור' style={{ minHeight: 42, padding: '0 12px', fontSize: 16, borderRadius: 11, border: '1px solid #c9ab76' }} />
                                    <div className={p.actions}>
                                        <button type='button' className={p.button} data-danger onClick={send} disabled={Boolean(busy) || typed.trim() !== review.purchaseNumber || !data?.configured || Boolean(review.files?.expiring)}>
                                            {busy === 'send' ? 'שולח…' : 'שלח לדפוס'}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </Panel>

                <Panel title='ההזמנות' Icon={Printer}
                    aside={<button type='button' className={`${p.button} ${p.small}`} onClick={refreshAll} disabled={Boolean(busy) || !counts.all}><RefreshCw size={15} aria-hidden='true' />{busy === 'all' ? 'מעדכן…' : 'עדכון מצב לכולן'}</button>}>
                    {!data && !error && <p className={k.unread}>טוען…</p>}
                    {data && orders.length === 0 && <p className={k.unread}>עוד לא נשלחה אף הזמנה.</p>}
                    {orders.length > 0 && (
                        <div className={k.tableBox}>
                            <div className={k.scroll}>
                                <table className={`${k.table} ${k.dense}`}>
                                    <thead><tr><th>אירוע</th><th>הזמנה</th><th>הספר</th><th>מצב</th><th>עודכן</th><th /></tr></thead>
                                    <tbody>
                                        {orders.map(order => (
                                            <tr key={order.id} data-tone={order.status === 'sending' ? 'soon' : order.status === 'failed' ? 'bad' : undefined}>
                                                <td>{order.title || order.weddingId}<small>{when(order.createdAt)}</small></td>
                                                <td>{order.purchaseNumber}<small className={p.id}>{order.orderNumber ? `ספק: ${order.orderNumber}` : order.orderId || ''}</small></td>
                                                <td>{BOOK_TYPES.find(t => t.id === order.bookType)?.label || order.bookType}<small>{order.quantity} עותקים · {order.pages} עמודים · {order.city}</small></td>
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
                    )}
                </Panel>
            </Sheet>
        </Page>
    )
}
