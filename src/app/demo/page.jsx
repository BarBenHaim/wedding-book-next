// /demo — the address a WhatsApp lead gets: the sample bar mitzvah book in the look of /start.
// Every picture here is a real screen of that sample event (made-up people, opened through /start
// on 13.12.2026). Public, saves nothing. No price: a price is said only when asked, in the chat.
import { heebo, heeboDisplay } from '@/app/fonts'
import { DEMO } from '@/lib/salesAgent/catalog'
import '../start/start-glass.css'
import styles from './demo.module.css'

const TITLE = 'ספר ברכות לבר מצווה, לדוגמה | Wedding Tales'
const DESCRIPTION = 'מדפדפים בספר של נועם, ומנסים לכתוב ברכה כמו אורח'
const IMAGE = 'https://app.weddingtales.co.il/demo/noam/og.jpg'
const CHAT = `https://wa.me/972515350253?text=${encodeURIComponent('ראיתי את ספר הדוגמה, אשמח לספר כזה')}`
const PAGES = ['אמא ואבא', 'סבתא רחל', 'סבא יוסף', 'אחות גדולה']

export const metadata = {
    title: TITLE,
    description: DESCRIPTION,
    robots: { index: false },
    openGraph: { title: TITLE, description: DESCRIPTION, url: DEMO.link, images: [{ url: IMAGE, width: 1200, height: 630 }] },
}

// The same host that serves this page, so a preview deploy stays on itself.
const local = address => {
    const url = new URL(address)
    return url.pathname + url.search
}

export default function DemoPage() {
    const book = local(DEMO.sampleBook)
    const write = local(DEMO.blessingPage)
    return (
        <div className={`wtg ${heebo.className}`} dir='rtl' style={{ '--font': heeboDisplay.style.fontFamily }}>
            <style>{'body > header, body > footer { display: none !important }'}</style>
            <picture>
                <source media='(min-aspect-ratio: 4/5)' srcSet='/start-assets/glass/wide.webp' />
                <img className='wts-sky' src='/start-assets/glass/tall.webp' alt='' />
            </picture>

            <div className='wts-screen'>
                <header className={`wts-top ${styles.top}`}>
                    <a href='https://weddingtales.co.il' className='wtg-logo' aria-label='Wedding Tales'>
                        <img src='/brand/logo.svg' alt='Wedding Tales' />
                    </a>
                </header>

                <main className={`wts-main ${styles.main}`}>
                    <h1>ספר ברכות לבר מצווה</h1>
                    <p className='wts-sub'>האורחים כותבים מהטלפון, ואתם מקבלים ספר בכריכה קשה.</p>

                    <a className={styles.book} href={book} aria-label='לדפדף בספר של נועם'>
                        <img src='/demo/noam/cover.webp' alt='כריכת ספר הברכות לבר המצווה של נועם' width='900' height='900' />
                    </a>
                    <a className='wtg-cta' href={book}>לדפדף בספר של נועם</a>

                    <h2 className={styles.gap}>כל ברכה בעמוד משלה</h2>
                    <div className={styles.pages}>
                        {PAGES.map((from, i) => (
                            <a key={from} className='wtg-glass' href={book}>
                                <img src={`/demo/noam/page-${i + 1}.webp`} alt={`העמוד של ${from}`} width='520' height='520' loading='lazy' />
                            </a>
                        ))}
                    </div>

                    <h2 className={styles.gap}>ככה האורחים כותבים</h2>
                    <p className='wts-sub'>סורקים QR באירוע, כותבים ברכה ומעלים תמונה. בלי אפליקציה ובלי הרשמה.</p>
                    <a className={styles.phone} href={write} aria-label='לנסות לכתוב ברכה'>
                        <img src='/demo/noam/guest.webp' alt='הטלפון של אורח: הברכה והתמונה מופיעות ישר בעמוד של הספר' width='600' height='1298' loading='lazy' />
                    </a>
                    <a className='wtg-cta' href={write}>לנסות לכתוב ברכה</a>
                    <p className='wts-free'>מה שתשלחו יופיע בספר לדוגמה בטלפון שלכם.</p>

                    <div className={`wtg-glass ${styles.end}`}>
                        <h2>רוצים ספר כזה?</h2>
                        <a className='wtg-cta is-wa' href={CHAT}>כותבים לנו בוואטסאפ</a>
                    </div>
                </main>
            </div>
        </div>
    )
}
