// /demo — the one address a WhatsApp lead gets (30.11.2026): flip through a
// sample book, then try the guest's blessing page. Public, saves nothing.
import { Noto_Serif_Hebrew } from 'next/font/google'
import { heebo } from '@/app/fonts'
import { DEMO, SALES_LINKS } from '@/lib/salesAgent/catalog'
import styles from './demo.module.css'

const serif = Noto_Serif_Hebrew({ subsets: ['hebrew', 'latin'], weight: ['700', '900'], display: 'swap' })

const TITLE = 'ספר ברכות לדוגמה | Wedding Tales'
const DESCRIPTION = 'מדפדפים בספר לדוגמה, ומנסים לכתוב ברכה כמו אורח'
const IMAGE = 'https://app.weddingtales.co.il/demo/og.jpg'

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
    return (
        <main dir='rtl' className={`${styles.page} ${heebo.className}`} style={{ '--serif': serif.style.fontFamily }}>
            <style>{'body > header, body > footer { display: none !important }'}</style>

            <header className={styles.sky}>
                <h1>ספר הברכות שלכם</h1>
                <p>ככה הוא נראה, וככה האורחים ממלאים אותו</p>
            </header>

            <section className={styles.card}>
                <h2>לדפדף בספר</h2>
                <p>כל ברכה בעמוד משלה, עם התמונה של מי שכתב אותה.</p>
                <a className={styles.book} href={local(DEMO.sampleBook)} aria-label='פתיחת הספר לדוגמה'>
                    <img src='/demo/book-cover.webp' alt='כריכת ספר ברכות לדוגמה לבר מצווה' width='760' height='760' />
                </a>
                <a className={styles.primary} href={local(DEMO.sampleBook)}>לפתוח את הספר ולדפדף</a>
            </section>

            <section className={styles.card}>
                <h2>לכתוב ברכה, כמו אורח</h2>
                <p>באירוע סורקים QR וזה העמוד שנפתח. בלי אפליקציה ובלי הרשמה.</p>
                <a className={styles.phone} href={local(DEMO.blessingPage)} aria-label='פתיחת עמוד הברכה'>
                    <img src='/demo/blessing-page.webp' alt='עמוד הברכה בטלפון: הברכה והתמונה מופיעות ישר בתוך עמוד הספר' width='560' height='1212' loading='lazy' />
                </a>
                <a className={styles.primary} href={local(DEMO.blessingPage)}>לנסות לכתוב ברכה</a>
                <p className={styles.note}>מה שתשלחו יופיע בספר לדוגמה בטלפון שלכם.</p>
            </section>

            <footer className={styles.end}>
                <a className={styles.secondary} href={SALES_LINKS.page}>לבנות ספר לאירוע שלכם</a>
                <a className={styles.back} href='https://wa.me/972515350253'>שאלה? כותבים לנו בוואטסאפ</a>
            </footer>
        </main>
    )
}
