// Moves the phone numbers off the publicly readable book documents into `wedding_contacts` (server only).
// Run only after the code that reads `wedding_contacts` is live. It prints counts, never a number.
//
//   node --env-file=.env.local scripts/move-owner-phones.mjs           counts what is where
//   node --env-file=.env.local scripts/move-owner-phones.mjs --copy    copies to wedding_contacts
//   node --env-file=.env.local scripts/move-owner-phones.mjs --strip   removes from a book only what was copied
import admin from 'firebase-admin'

const mode = process.argv[2] || '--count'
if (!['--count', '--copy', '--strip'].includes(mode)) throw new Error(`unknown option ${mode}`)
admin.initializeApp({ credential: admin.credential.cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
}) })
const db = admin.firestore()
const remove = admin.firestore.FieldValue.delete()

const books = await db.collection('weddings').get()
const count = { books: books.size, ownerPhoneOnBook: 0, shippingPhoneOnBook: 0, copied: 0, stripped: 0, notCopiedYet: 0 }
for (const book of books.docs) {
    const data = book.data()
    const shipping = data.printOrder?.shippingAddress?.phone
    if (data.ownerPhone) count.ownerPhoneOnBook++
    if (shipping) count.shippingPhoneOnBook++
    if (!('ownerPhone' in data) && !('phoneNormalized' in data) && !shipping) continue

    const ref = db.collection('wedding_contacts').doc(book.id)
    const kept = (await ref.get()).data() || {}
    // what is already kept is newer than what is on the book, and is not written over
    const missing = {}
    if (data.ownerPhone && !('ownerPhone' in kept)) {
        missing.ownerPhone = data.ownerPhone
        if (data.phoneNormalized) missing.phoneNormalized = data.phoneNormalized
    }
    if (shipping && !kept.shippingPhone) missing.shippingPhone = shipping
    if (mode === '--copy' && Object.keys(missing).length) {
        await ref.set(missing, { merge: true })
        count.copied++
    }
    if (mode !== '--strip') continue
    if (Object.keys(missing).length) { count.notCopiedYet++; continue }
    await book.ref.update({
        ownerPhone: remove,
        phoneNormalized: remove,
        ...(shipping ? { 'printOrder.shippingAddress.phone': remove } : {}),
    })
    count.stripped++
}
console.log(mode, count)
