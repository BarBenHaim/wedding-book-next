export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

import { noPublic, readContact, saveContact, withContact } from '@/lib/server/ownerContacts'
import { NextResponse } from 'next/server'
import { adminAuth, adminDb } from '@/lib/firebaseAdmin'
import { FieldValue } from 'firebase-admin/firestore'
import { isSuperAdmin } from '@/lib/superAdmin'
import { ownerPhoneUnconfirmed } from '@/lib/manageLinks'
import { COL, resolveWeddings, renderForWedding, renderPlainForWedding, sendToWedding, sendCampaign, sendTest, manageLinkForSend, waLinkFor, normalizePhone, DEFAULT_TEMPLATES, DEFAULT_AUTOMATIONS, waRecipients as buildWaRecipients } from '@/lib/emailEngine'
import { quickTemplate, noteLine } from '@/lib/customerMessages'

// Consolidated super-admin endpoint for the email system. Mirrors the
// /api/studio op-based pattern. Auth: Firebase ID token that resolves to
// a super-admin email.

function newId(prefix) {
    return prefix + '_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

// Validate client attachment payloads: array of { filename, contentBase64 }.
// Caps total base64 size (~6MB of files) so a request can't blow up email/SMTP.
function parseAttachments(raw) {
    if (!Array.isArray(raw)) return { list: undefined, tooBig: false }
    const list = raw
        .filter(a => a && typeof a.filename === 'string' && typeof a.contentBase64 === 'string' && a.contentBase64)
        .map(a => ({ filename: a.filename, contentBase64: a.contentBase64 }))
    const totalChars = list.reduce((n, a) => n + a.contentBase64.length, 0)
    return { list: list.length ? list : undefined, tooBig: totalChars > 9000000 }
}

async function authSuper(req) {
    const h = req.headers.get('authorization')
    if (!h?.startsWith('Bearer ')) return { ok: false, status: 401, error: 'Unauthorized' }
    try {
        const decoded = await adminAuth.verifyIdToken(h.split('Bearer ')[1])
        if (!isSuperAdmin(decoded.email)) return { ok: false, status: 403, error: 'Forbidden' }
        return { ok: true, email: decoded.email }
    } catch {
        return { ok: false, status: 401, error: 'Invalid token' }
    }
}

function sortByTimeDesc(items, field) {
    return items.sort((a, b) => {
        const av = a[field]?.toMillis ? a[field].toMillis() : 0
        const bv = b[field]?.toMillis ? b[field].toMillis() : 0
        return bv - av
    })
}

// Synthetic wedding for previews — has a token already so no DB write.
function sampleWedding() {
    const d = new Date()
    d.setUTCDate(d.getUTCDate() + 14)
    return {
        id: 'sample',
        brideName: 'יעל',
        groomName: 'יואב',
        celebrantName: '',
        weddingDate: d.toISOString().slice(0, 10),
        slug: 'sample',
        ownerEmail: 'demo@weddingtales.co.il',
        eventType: 'wedding',
        digitalTokens: ['preview-token'],
    }
}

export async function POST(req) {
    const auth = await authSuper(req)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

    let body
    try {
        body = await req.json()
    } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }
    const { op } = body || {}

    try {
        switch (op) {
            case 'listTemplates': {
                const snap = await adminDb.collection(COL.templates).get()
                const items = sortByTimeDesc(snap.docs.map(d => ({ id: d.id, ...d.data() })), 'updatedAt')
                return NextResponse.json({ items })
            }
            case 'saveTemplate': {
                const t = body.template || {}
                const id = t.id || newId('tmpl')
                await adminDb.collection(COL.templates).doc(id).set(
                    {
                        name: t.name || 'ללא שם',
                        subject: t.subject || '',
                        body: t.body || '',
                        updatedAt: FieldValue.serverTimestamp(),
                        createdAt: t.createdAt || FieldValue.serverTimestamp(),
                    },
                    { merge: true },
                )
                return NextResponse.json({ ok: true, id })
            }
            case 'deleteTemplate': {
                if (!body.id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
                await adminDb.collection(COL.templates).doc(body.id).delete()
                return NextResponse.json({ ok: true })
            }
            case 'seedDefaults': {
                // Templates — create the journey set if none exist; otherwise
                // map existing names so automations can still be wired.
                const tSnap = await adminDb.collection(COL.templates).get()
                const nameToId = {}
                let templatesCreated = 0
                if (tSnap.empty) {
                    for (const t of DEFAULT_TEMPLATES) {
                        const id = newId('tmpl')
                        await adminDb.collection(COL.templates).doc(id).set({
                            ...t,
                            createdAt: FieldValue.serverTimestamp(),
                            updatedAt: FieldValue.serverTimestamp(),
                        })
                        nameToId[t.name] = id
                        templatesCreated++
                    }
                } else {
                    tSnap.docs.forEach(d => {
                        nameToId[d.data().name] = d.id
                    })
                }
                // Automations — create the journey rules if none exist.
                const aSnap = await adminDb.collection(COL.automations).get()
                let automationsCreated = 0
                if (aSnap.empty) {
                    for (const a of DEFAULT_AUTOMATIONS) {
                        const templateId = nameToId[a.templateName]
                        if (!templateId) continue
                        await adminDb.collection(COL.automations).doc(newId('auto')).set({
                            name: a.name,
                            templateId,
                            trigger: a.trigger,
                            active: a.active !== false,
                            createdAt: FieldValue.serverTimestamp(),
                            updatedAt: FieldValue.serverTimestamp(),
                        })
                        automationsCreated++
                    }
                }
                return NextResponse.json({ ok: true, templatesCreated, automationsCreated })
            }
            case 'listAutomations': {
                const snap = await adminDb.collection(COL.automations).get()
                return NextResponse.json({ items: snap.docs.map(d => ({ id: d.id, ...d.data() })) })
            }
            case 'saveAutomation': {
                const a = body.automation || {}
                const id = a.id || newId('auto')
                await adminDb.collection(COL.automations).doc(id).set(
                    {
                        name: a.name || 'ללא שם',
                        templateId: a.templateId || '',
                        trigger: a.trigger || { type: 'beforeWedding', offsetDays: 14 },
                        active: a.active !== false,
                        updatedAt: FieldValue.serverTimestamp(),
                        createdAt: a.createdAt || FieldValue.serverTimestamp(),
                    },
                    { merge: true },
                )
                return NextResponse.json({ ok: true, id })
            }
            case 'deleteAutomation': {
                if (!body.id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
                await adminDb.collection(COL.automations).doc(body.id).delete()
                return NextResponse.json({ ok: true })
            }
            case 'listCampaigns': {
                const snap = await adminDb.collection(COL.campaigns).get()
                const items = sortByTimeDesc(snap.docs.map(d => ({ id: d.id, ...d.data() })), 'createdAt').slice(0, 80)
                return NextResponse.json({ items })
            }
            case 'deleteCampaign': {
                if (!body.id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
                await adminDb.collection(COL.campaigns).doc(body.id).delete()
                return NextResponse.json({ ok: true })
            }
            case 'preview': {
                const segment = body.segment || { type: 'all' }
                const weddings = await resolveWeddings(segment)
                const sample = weddings.slice(0, 8).map(w => ({
                    id: w.id,
                    name:
                        w.brideName && w.groomName
                            ? `${w.brideName} ו${w.groomName}`
                            : w.celebrantName || w.brideName || w.groomName || '—',
                    email: w.ownerEmail || w.email || '',
                    weddingDate: w.weddingDate || '',
                }))
                const rendered = await renderForWedding(
                    { subject: body.subject || '', body: body.body || '' },
                    sampleWedding(),
                )
                return NextResponse.json({ count: weddings.length, sample, preview: rendered })
            }
            case 'send': {
                const segment = body.segment || { type: 'all' }
                let template
                if (body.templateId) {
                    const t = await adminDb.collection(COL.templates).doc(body.templateId).get()
                    if (!t.exists) return NextResponse.json({ error: 'Template not found' }, { status: 404 })
                    template = t.data()
                } else {
                    template = { subject: body.subject || '', body: body.body || '' }
                }
                const scheduleFor = body.scheduleFor ? new Date(body.scheduleFor) : null
                const att = parseAttachments(body.attachments)
                if (att.tooBig) return NextResponse.json({ error: 'הקבצים המצורפים גדולים מדי (מקסימום ~6MB)' }, { status: 413 })
                const id = newId('camp')
                if (scheduleFor && scheduleFor.getTime() > Date.now()) {
                    if (att.list) return NextResponse.json({ error: 'תזמון עם קבצים מצורפים אינו נתמך — שלחו מיד או הסירו את הקבצים' }, { status: 400 })
                    await adminDb.collection(COL.campaigns).doc(id).set({
                        templateId: body.templateId || null,
                        subject: template.subject,
                        body: template.body,
                        segment,
                        status: 'scheduled',
                        scheduledFor: scheduleFor,
                        createdAt: FieldValue.serverTimestamp(),
                        createdBy: auth.email,
                    })
                    return NextResponse.json({ ok: true, scheduled: true, id, when: scheduleFor.toISOString() })
                }
                const result = await sendCampaign({ template, segment, source: { kind: 'campaign', id }, attachments: att.list })
                await adminDb.collection(COL.campaigns).doc(id).set({
                    templateId: body.templateId || null,
                    subject: template.subject,
                    body: template.body,
                    segment,
                    status: 'sent',
                    sentAt: FieldValue.serverTimestamp(),
                    createdAt: FieldValue.serverTimestamp(),
                    createdBy: auth.email,
                    result,
                })
                return NextResponse.json({ ok: true, sent: true, id, result })
            }
            case 'sendTest': {
                const to = (body.to || auth.email || '').trim()
                if (!to) return NextResponse.json({ error: 'Missing test recipient' }, { status: 400 })
                const att = parseAttachments(body.attachments)
                if (att.tooBig) return NextResponse.json({ error: 'הקבצים המצורפים גדולים מדי (מקסימום ~6MB)' }, { status: 413 })
                const r = await sendTest({ template: { subject: body.subject || '', body: body.body || '' }, to, attachments: att.list })
                return NextResponse.json(r)
            }
            case 'waRecipients': {
                const segment = body.segment || { type: 'all' }
                const items = await buildWaRecipients({ subject: body.subject || '', body: body.body || '' }, segment)
                return NextResponse.json({ items })
            }
            // The three hand-sent messages of the admin (lib/customerMessages.js). The wording is fixed on the
            // server: the browser names a kind and an optional note, never a body, so this route cannot be used
            // to send arbitrary mail from the company address.
            case 'quickPreview':
            case 'quickSend': {
                const tpl = quickTemplate(body.kind)
                if (!tpl) return NextResponse.json({ error: 'Unknown message kind' }, { status: 400 })
                if (!body.weddingId || typeof body.weddingId !== 'string') return NextResponse.json({ error: 'Missing weddingId' }, { status: 400 })
                const snap = await adminDb.collection('weddings').doc(body.weddingId).get()
                if (!snap.exists) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
                const wedding = { id: snap.id, ...withContact(snap.data(), await readContact(snap.id)) }
                const extra = { noteLine: noteLine(body.note) }
                const to = (wedding.ownerEmail || wedding.email || '').trim()
                if (op === 'quickSend' && !to) return NextResponse.json({ error: 'לאירוע אין כתובת מייל' }, { status: 400 })
                const phone = (wedding.ownerPhone || wedding.phone || '').toString().trim()
                // One preview goes out both ways, WhatsApp and mail, so the one link is decided once for both. It
                // needs no password: a number that is not the owner's on the book, or was the owner's before this one, gets the words without it.
                const toOwner = wedding.ownerPhone ? !ownerPhoneUnconfirmed(wedding) : !phone && Boolean(to)
                const manage = toOwner ? await manageLinkForSend(tpl, wedding) : ''
                if (op === 'quickSend') {
                    const r = await sendToWedding({ template: tpl, wedding, source: { kind: 'quick', message: body.kind, by: auth.email }, extra, manage })
                    return NextResponse.json({ ok: Boolean(r.sent), ...r })
                }
                const mail = await renderForWedding(tpl, wedding, extra, manage)
                const plain = await renderPlainForWedding(tpl, wedding, extra, manage)
                const hasPhone = Boolean(normalizePhone(phone))
                return NextResponse.json({
                    subject: mail.subject,
                    html: mail.html,
                    text: plain.text,
                    to,
                    hasEmail: Boolean(to),
                    phone,
                    hasPhone,
                    waLink: hasPhone ? waLinkFor(phone, plain.text) : '',
                })
            }
            case 'setPhone': {
                if (!body.weddingId) return NextResponse.json({ error: 'Missing weddingId' }, { status: 400 })
                const ownerPhone = (body.phone || '').toString().trim()
                await saveContact(body.weddingId, { ownerPhone })
                await adminDb.collection('weddings').doc(body.weddingId)
                    .set({ ...noPublic('ownerPhone'), ...(ownerPhone ? { ownerPhoneUnconfirmed: false } : {}) }, { merge: true })
                return NextResponse.json({ ok: true })
            }
            default:
                return NextResponse.json({ error: `Unknown op: ${op}` }, { status: 400 })
        }
    } catch (err) {
        console.error(`[admin/email] op=${op} failed:`, err)
        return NextResponse.json({ error: err?.message || 'Internal error' }, { status: 500 })
    }
}
