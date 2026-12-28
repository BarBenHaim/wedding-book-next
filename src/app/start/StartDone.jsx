'use client'

// The last screen of /start. A book nobody gets the link to stays empty, so there is one thing to
// do here: send it. The rest waits under "אחר כך".

import { useState } from 'react'
import Link from 'next/link'
import { printPrice } from '@/lib/onboarding'
import { inviteHref, inviteLine } from '@/lib/startShare'

const WhatsApp = () => (
    <svg viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'>
        <path d='M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.6 1 2.7.1.2 1.8 2.8 4.5 3.9 1.7.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.8-.4Z' />
    </svg>
)

export default function StartDone({ title, blessed, links = {}, wedding, inApp, onApp, onShare, onManage, copied, onCopy, payHref, price }) {
    const [sent, setSent] = useState(false)

    function share() {
        setSent(true)
        onShare()
    }

    return (
        <section className='wtg-glass wtg-done'>
            <div key={sent ? 'waiting' : 'open'} className='wtg-said' role='status'>
                <h1>{sent ? (blessed ? 'מחכים לברכה הבאה' : 'מחכים לברכה הראשונה') : `הספר של ${title} פתוח`}</h1>
                <p className='wtg-sub'>
                    {sent
                        ? 'כל ברכה שנכתבת נכנסת ישר לספר.'
                        : blessed === 'saved' ? 'הברכה שלכם בפנים. עכשיו שולחים, ומגיעות עוד.'
                            // a slow line: not confirmed yet, so it is not said
                            : blessed ? 'הברכה שלכם בדרך לספר. בינתיים שולחים.' : 'עכשיו שולחים, והברכות מתחילות להגיע.'}
                </p>
            </div>

            {sent ? (
                <span className='wtg-waiting' aria-hidden='true'><i /><i /><i /></span>
            ) : (
                <div className='wtg-bubble'>
                    <p>{inviteLine(title)}</p>
                    <span dir='ltr'>{links.guest}</span>
                </div>
            )}

            <a className='wtg-cta is-wa' href={inviteHref(title, links.guest)} target='_blank' rel='noopener noreferrer' onClick={share}>
                <WhatsApp />
                {sent ? 'שולחים לעוד קבוצה' : wedding ? 'שולחים לאורחים בוואטסאפ' : 'שולחים לקבוצה המשפחתית'}
            </a>
            {!wedding && !sent && <p className='wtg-note'>הפתעה? שולחים לקבוצה בלי מי שמפתיעים.</p>}

            <a className='wtg-link' href={links.guest} target='_blank' rel='noopener noreferrer'>
                {blessed ? 'כותבים עוד ברכה' : sent ? 'כותבים ברכה גם בעצמכם' : 'קודם כותבים ברכה ראשונה'}
            </a>

            {inApp && <button type='button' className='wtg-ghost' onClick={onApp}>ממשיכים באפליקציה ←</button>}

            <details className='wtg-later'>
                <summary>אחר כך</summary>
                <div>
                    <div className='wtg-linkRow'>
                        <div>
                            <b>הקישור לאורחים</b>
                            <span dir='ltr'>{links.guest}</span>
                        </div>
                        <button type='button' className={`wtg-mini ${copied ? 'is-done' : ''}`} onClick={onCopy}>
                            {copied ? 'הועתק ✓' : 'העתקה'}
                        </button>
                    </div>
                    {!inApp && (
                        <>
                            <div className='wtg-two'>
                                <a className='wtg-ghost' href={links.book} target='_blank' rel='noopener noreferrer'>הציצו בספר</a>
                                <button type='button' className='wtg-ghost' onClick={onManage}>לניהול האירוע ←</button>
                            </div>
                            <Link className='wtg-link' href='/my'>לכל האירועים שלי</Link>
                        </>
                    )}
                    <p className='wtg-note'>
                        רוצים אותו מודפס, בכריכה קשה עד הבית? {price || printPrice()} ₪.{' '}
                        <a href={payHref} target='_blank' rel='noopener noreferrer'>דברו איתנו</a>
                    </p>
                </div>
            </details>
        </section>
    )
}
