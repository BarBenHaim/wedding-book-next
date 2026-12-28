// Moves owner and shipping details off the publicly readable book documents into `wedding_contacts` (server
// only). Run only after the code that reads `wedding_contacts` is live. It prints counts, never a value.
//
//   node --env-file=.env.local scripts/move-owner-details.mjs           counts what is where
//   node --env-file=.env.local scripts/move-owner-details.mjs --copy    copies to wedding_contacts
//   node --env-file=.env.local scripts/move-owner-details.mjs --strip   removes from a book only what was copied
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

// where a detail is on a book → where it is kept
const FIELDS = [
    ['ownerPhone', 'ownerPhone'], ['phoneNormalized', 'phoneNormalized'], ['ownerEmail', 'ownerEmail'],
    ['previousOwners', 'previousOwners'], ['printOrder.shippingAddress', 'shipping'],
]
const at = (data, path) => path.split('.').reduce((value, key) => value?.[key], data)

const books = await db.collection('weddings').get()
const count = { books: books.size, onBook: {}, copied: 0, stripped: 0, notCopiedYet: 0 }
for (const book of books.docs) {
    const data = book.data()
    const there = FIELDS.filter(([from]) => at(data, from) !== undefined)
    if (!there.length) continue
    for (const [from] of there) if (at(data, from)) count.onBook[from] = (count.onBook[from] || 0) + 1

    const ref = db.collection('wedding_contacts').doc(book.id)
    const kept = (await ref.get()).data() || {}
    // what is already kept is newer than what is on the book, and is not written over
    const missing = Object.fromEntries(there
        .filter(([from, to]) => at(data, from) && !(to in kept))
        .map(([from, to]) => [to, at(data, from)]))
    if (mode === '--copy' && Object.keys(missing).length) {
        await ref.set(missing, { merge: true })
        count.copied++
    }
    if (mode !== '--strip') continue
    if (Object.keys(missing).length) { count.notCopiedYet++; continue }
    await book.ref.update(Object.fromEntries(there.map(([from]) => [from, remove])))
    count.stripped++
}
console.log(mode, count)
