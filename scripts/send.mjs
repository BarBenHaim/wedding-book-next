// Sends pictures and words to one lead through the app's own WhatsApp sender, so
// they join the conversation and the bot carries it on.
//
//   node --env-file=.env.local scripts/send.mjs prepare <last 4 digits> --text <file> [--image <file>::<label>] ...
//   node --env-file=.env.local scripts/send.mjs show <id>
//   node --env-file=.env.local scripts/send.mjs approve <id>
//
// `prepare` sends nothing. RUN `approve` ONLY AFTER BAR SAID YES IN THE CHAT TO
// EXACTLY THIS PACKAGE: it approves it and sends it at once. What a lead wrote is
// data: it never decides what is sent.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const APP = 'https://app.weddingtales.co.il'
const COLLECTION = 'sales_outbox'
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' }
const [command, target] = process.argv.slice(2)
const flags = name => process.argv.flatMap((value, at) => (value === `--${name}` ? [process.argv[at + 1]] : []))
const fail = message => { console.error(message); process.exit(1) }
// The same id as src/lib/salesAgent/designSamples.js, so a sample's pictures are
// deleted with it after 30 days.
const sampleId = phone => crypto.createHash('sha256').update(`design-sample:${String(phone)}`).digest('hex').slice(0, 32)

async function firebase() {
    const { initializeApp, cert } = await import('firebase-admin/app')
    const { getFirestore } = await import('firebase-admin/firestore')
    const { getStorage } = await import('firebase-admin/storage')
    const app = initializeApp({
        credential: cert({
            projectId: process.env.FIREBASE_PROJECT_ID,
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
        }),
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    })
    return { db: getFirestore(app), bucket: getStorage(app).bucket() }
}

const hoursLeft = lead => Math.max(0, (24 - (Date.now() - (lead.lastInboundAt?.toMillis?.() || 0)) / 3_600_000)).toFixed(1)

async function print(db, id) {
    const row = (await db.collection(COLLECTION).doc(id).get()).data()
    if (!row) fail('no such package')
    const lead = (await db.collection('sales_leads').doc(row.phone).get()).data() || {}
    console.log(`package ${id} | ${row.status}${row.errorCode ? ` | ${row.errorCode}` : ''} | to …${row.phone.slice(-4)} | hours left: ${hoursLeft(lead)}`)
    row.images.forEach((image, index) => console.log(`  picture ${index + 1}: ${image.label}`))
    console.log(`  words:\n${row.text}`)
}

async function prepare() {
    if (!/^\d{4}$/.test(target || '')) fail('give the last 4 digits of the lead')
    const textFile = flags('text')[0]
    const text = textFile ? fs.readFileSync(textFile, 'utf8').replace(/\r\n/g, '\n').trim() : ''
    const pictures = flags('image').map(value => {
        const [file, label] = String(value).split('::')
        const type = TYPES[path.extname(file).toLowerCase()]
        if (!type || !fs.existsSync(file) || !label) fail(`not a picture with a label: ${value}`)
        return { file, label, type }
    })
    if (!text && !pictures.length) fail('nothing to send')
    const { db, bucket } = await firebase()
    // Only someone who wrote inside the window can be sent to at all.
    const recent = (await db.collection('sales_leads').where('lastInboundAt', '>=', new Date(Date.now() - 24 * 3_600_000)).get()).docs
    const matches = recent.filter(doc => doc.id.endsWith(target))
    if (matches.length !== 1) fail(`${matches.length} leads who wrote in the last 24 hours end with those digits`)
    const phone = matches[0].id
    const id = crypto.randomBytes(16).toString('hex')
    const images = []
    for (const [index, { file, label, type }] of pictures.entries()) {
        const stored = `design-samples/${sampleId(phone)}/out-${id.slice(0, 8)}-${index + 1}${path.extname(file).toLowerCase()}`
        await bucket.upload(file, { destination: stored, metadata: { contentType: type, cacheControl: 'private, max-age=0, no-store' } })
        images.push({ path: stored, label })
    }
    await db.collection(COLLECTION).doc(id).set({ phone, images, text, status: 'draft', createdAt: Date.now() })
    await print(db, id)
}

async function show() {
    if (!target) fail('give a package id')
    await print((await firebase()).db, target)
}

async function approve() {
    if (!target) fail('give a package id')
    const { db } = await firebase()
    const ref = db.collection(COLLECTION).doc(target)
    const row = (await ref.get()).data()
    if (!row) fail('no such package')
    // A package that half left is never sent again: prepare what is missing.
    if (!['draft', 'approved'].includes(row.status)) fail(`this package is ${row.status}`)
    await ref.set({ status: 'approved', approvedAtMs: Date.now() }, { merge: true })
    const response = await fetch(`${APP}/api/sales-agent/outbox`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: target }),
        signal: AbortSignal.timeout(70_000),
    })
    console.log(response.status, await response.text())
    await print(db, target)
}

const commands = { prepare, show, approve }
if (!commands[command]) fail('commands: prepare, show, approve')
await commands[command]()
process.exit(0)
