// The dev server for looking at the Numa screens on this computer: made-up Firebase settings and the real keys
// blanked, so no book is opened, read or mailed about, whatever .env.local holds.
//
//   node scripts/numa-dev.mjs          with TALI_PAY_AT_END on  → http://localhost:3217/numa
//   node scripts/numa-dev.mjs --off    with it off, as the live site is now
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const env = {
    ...process.env,
    TALI_PAY_AT_END: process.argv.includes('--off') ? 'false' : 'true',
    NEXT_PUBLIC_FIREBASE_API_KEY: 'fake',
    NEXT_PUBLIC_FIREBASE_APP_ID: 'fake',
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'fake.invalid',
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '1',
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'fake-preview',
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'fake-preview.invalid',
    // a variable that is already set wins over .env files
    FIREBASE_PROJECT_ID: '',
    FIREBASE_CLIENT_EMAIL: '',
    FIREBASE_PRIVATE_KEY: '',
    MAIL_USER: '',
    MAIL_PASS: '',
}
spawn(process.execPath, [`${root}node_modules/next/dist/bin/next`, 'dev', '-p', '3217'], { cwd: root, env, stdio: 'inherit' })
