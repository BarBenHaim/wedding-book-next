// State of the owner's test chat (rules in ownerTestCore.js). The test lead is
// deleted when a test opens, so each one starts as a first contact, and again
// when it closes, so nothing is left to follow up on or to count.
import { adminDb } from '@/lib/firebaseAdmin'
import { deleteLeads } from './leads'
import { OWNER_TEST_PHONE, ownerTestRunning } from './ownerTestCore'

const stateRef = () => adminDb.collection('sales_runtime').doc('owner_test')

export async function ownerTestActive(nowMs = Date.now()) {
    const snap = await stateRef().get()
    return snap.exists && ownerTestRunning(snap.data(), nowMs)
}

export async function startOwnerTest(nowMs = Date.now()) {
    await deleteLeads([OWNER_TEST_PHONE])
    await stateRef().set({ startedAtMs: nowMs, lastAtMs: nowMs })
}

export async function touchOwnerTest(nowMs = Date.now()) {
    // update, not set: a message that lands after "סיום" must not reopen the test.
    await stateRef().update({ lastAtMs: nowMs })
}

export async function stopOwnerTest() {
    await stateRef().delete()
    await deleteLeads([OWNER_TEST_PHONE])
}
