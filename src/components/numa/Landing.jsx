'use client'

// /numa, one to one with the approved prototype. Prices and the launch date come from the server.
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef } from 'react'
import { numaFont } from './font'
import { startStory } from './storyScroll'
import './landing.css'

const IMG = '/numa/img'
const FAQ = [
    ['צריך להוריד אפליקציה?', 'לא. שולחים קישור בוואטסאפ, וכל אחד כותב ומעלה תמונה מהטלפון.'],
    ['ומה עם סבא וסבתא?', 'מישהו מהמשפחה כותב בשבילם, או מצלם ברכה שכתבו ביד. גם היא נכנסת לספר.'],
    ['מתי משלמים?', 'פותחים בחינם. משלמים רק כשיש לפחות 10 ברכות, ראיתם את הספר ואישרתם להדפסה.'],
    ['ואם מישהו כתב משהו לא מתאים?', 'רואים כל ברכה, ומורידים אותה בלחיצה לפני שמשהו מודפס.'],
    ['אפשר להתחיל לפני האירוע?', 'כן, והכי טוב כבר בשבוע שלפני. מי שלא מגיע כותב מרחוק.'],
    ['כמה זמן עד שהספר מגיע?', 'בערך 14 ימי עסקים מהאישור, עד הבית.'],
    ['מה עם התמונות שלנו?', 'הן משמשות רק לספר שלכם ולא מתפרסמות בשום מקום.'],
]

export default function Landing({ price, listPrice, openPath = '/numa/open' }) {
    const root = useRef(null)
    useEffect(() => startStory(root.current, openPath), [openPath])
    const launch = price < listPrice
    const was = launch ? <s>מ־1.2 {listPrice} ₪</s> : null

    return (
        <div className={`${numaFont.variable} numa`} ref={root} dir='rtl'>
            {launch && <p className='promo' style={{ margin: 0 }}>מחיר השקה למי שפותחים ספר עד 31.1</p>}
            <header><a className='logo' href='#top'>Wedding <i>Tales</i></a><a className='menu' href='#price'>המחיר</a></header>

            <section className='story' id='top'>
                <div className='stage' id='stage'>
                    <div className='media' id='media'>
                        <div className='frame' id='frame'>
                            <img src={`${IMG}/v4-hero.jpg`} alt='ילד בבר מצווה צוחק, עטוף בטלית, מול שמיים כחולים' />
                            <div className='tag'><span id='tagEv'>ספר הברכות · בר מצווה</span><span>2027</span></div>
                            <div className='nm' id='nm'>איתי</div>
                            <img src={`${IMG}/v4-hero-cut.png`} alt='' id='cut' />
                            <div className='bub' id='bub'>סבתא כתבה שלושה עמודים.</div>
                            <div className='spine' id='spine' />
                            <span className='sample' id='sample'>תמונה לדוגמה</span>
                        </div>
                        <div className='pages'>
                            <p className='snote' id='snote'>ספר לדוגמה. בספר שלכם, התמונות והמילים של האורחים שלכם.</p>
                            <div className='sp' data-k='0'><img src={`${IMG}/v4-spread1.jpg`} alt='ספר פתוח: סבתא ונכד בצד אחד, ברכה בצד השני' /></div>
                            <div className='sp' data-k='1'><img src={`${IMG}/v4-spread2.jpg`} alt='ספר פתוח: תמונות של אורחים, ו-128 ברכות' /></div>
                        </div>
                    </div>
                    <div className='dock'>
                        <div className='intro'>
                            <p className='eyebrow'>ספר ברכות · בר מצווה, בת מצווה וחתונה</p>
                            <h1 id='h1'>כל מי שאוהב אותו. בספר אחד.</h1>
                            <input className='pill' id='n1' maxLength={18} autoComplete='off' placeholder='איך קוראים לחוגג?' aria-label='השם לכריכה' />
                            <a className='btn' data-open href={openPath} style={{ marginTop: 10 }}>לפתוח את הספר של <span className='nmv'>איתי</span></a>
                            <p className='price'>כריכה קשה <b>{price} ₪</b> {was} · משלמים בסוף</p>
                            <p className='anchors'><a href='#inside'>מה בפנים</a><a href='#price'>המחיר</a><a href='#how'>איך זה עובד</a></p>
                        </div>
                        <div className='caps' id='caps' aria-live='polite'>
                            <div className='cap' data-c='0'><b>השם, על הכריכה.</b><span>כותבים שם, והוא כבר שם.</span></div>
                            <div className='cap' data-c='1'><b>ומשפט אחד מכם.</b><span>על הכריכה, ליד התמונה.</span></div>
                            <div className='cap' data-c='2'><b>כריכה קשה. ספר אמיתי.</b><span>22×22, נייר עבה, משלוח עד הבית.</span></div>
                            <div className='cap' data-c='3'><b>כל אורח, עמוד משלו.</b><span>ברכה ותמונה מהטלפון, בלי אפליקציה.</span></div>
                            <div className='cap' data-c='4'><b>128 ברכות. ספר אחד.</b><span>גם מי שלא הגיע, כותב מרחוק.</span></div>
                            <div className='cap' data-c='5'><b>הוא יגדל. המילים נשארות.</b><span>רואים את כל הספר לפני שמשלמים.</span></div>
                        </div>
                    </div>
                </div>
            </section>

            <section className='band' id='price'>
                <h2>ספר אחד. הכל בפנים.</h2>
                <div className='offer'>
                    <div className='row'>
                        <h3>הספר המודפס {launch && <em>מחיר השקה</em>}</h3>
                        <a className='go' data-open href={openPath} aria-label='לפתוח ספר'>←</a>
                        <div className='p'>{price} ₪{was}</div>
                        <p className='d'>כריכה קשה 22×22, עמוד לכל אורח, ומשלוח עד הבית.</p>
                    </div>
                </div>
                <p className='fine'>פותחים בחינם. משלמים רק כשהספר מלא ואהבתם.{launch && ' מי שפותח עד 31.1 שומר את המחיר, גם אם האירוע אחר כך.'}</p>
            </section>

            <section className='band' id='inside' style={{ paddingTop: 20 }}>
                <h2>ככה זה נראה ביד.</h2>
                <div className='show'>
                    <div className='big'><img src={`${IMG}/v4-hands.jpg`} alt='ספר ברכות בכריכה קשה בידיים של אמא' /></div>
                    <div className='two'><img src={`${IMG}/v4-spread1.jpg`} alt='' /><img src={`${IMG}/v4-spread2.jpg`} alt='' /></div>
                </div>
                <p className='note' style={{ marginTop: 10 }}>תמונות לדוגמה. בספר שלכם, התמונות והמילים של האורחים שלכם.</p>
            </section>

            <section className='band' id='how' style={{ paddingTop: 20 }}>
                <h2>רואים לפני שמדפיסים.</h2>
                <p className='lead'>פותחים בחינם. משלמים רק אחרי שראיתם את כל הספר.</p>
                <ul className='prom'>
                    <li><b>קישור אחד בוואטסאפ</b><span>שולחים לכולם, כותבים מהטלפון</span></li>
                    <li><b>ברכה לא מתאימה?</b><span>יורדת בלחיצה, לפני ההדפסה</span></li>
                    <li><b>משלמים בסוף</b><span>מ־10 ברכות, אחרי שראיתם הכל</span></li>
                    <li><b>משלוח עד הבית</b><span>בערך 14 ימי עסקים מהאישור</span></li>
                </ul>
                <p className='ask'>יש שאלה? <a href='#faq'>התשובות כאן למטה</a></p>
            </section>

            <section className='gift'>
                <h2>פותחים ספר במתנה?</h2>
                <p>סבא וסבתא או החברים פותחים את הספר ושולחים לכולם. המשפחה מקבלת אותו מלא, עם הברכות של כל מי שאוהב אותם.</p>
                <a className='btn' data-open href={openPath}>לפתוח ספר במתנה</a>
                <small>משלמים רק בסוף, כשהספר מלא ומוכן להדפסה.</small>
            </section>

            <section className='home'>
                <img src={`${IMG}/v4-home.jpg`} alt='אמא ובנה מדפדפים בספר הברכות בבית' />
                <div><h2>האירוע נגמר בלילה אחד.</h2><p>הספר נשאר על המדף, ופותחים אותו שוב בכל יום הולדת.</p></div>
            </section>

            <section className='band' id='faq'>
                <h2>שאלות ותשובות</h2>
                <div style={{ marginTop: 18 }}>
                    {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
                </div>
            </section>

            <footer>
                <a className='logo' href='#top'>Wedding <i>Tales</i></a>
                <p><a href='/terms'>תקנון</a> · <a href='/privacy'>פרטיות</a></p>
            </footer>

            <div className='bar' id='bar'>
                <div className='in'>
                    <input className='pill' id='n2' maxLength={18} autoComplete='off' placeholder='השם לכריכה' aria-label='השם לכריכה' />
                    <a className='btn' data-open id='barBtn' href={openPath}>לפתוח את הספר</a>
                    <p className='price'>כריכה קשה <b>{price} ₪</b> {was}<span className='ps'> · משלמים בסוף</span></p>
                </div>
            </div>
        </div>
    )
}
