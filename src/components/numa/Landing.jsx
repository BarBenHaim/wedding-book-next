'use client'

// /numa: the book first. The covers are drawn by the book's own cover template, the pages and the phone screens
// are photographs of the real ones (scripts in /numa/preview), and everybody in them is made up. The three
// pictures with words inside were drawn with gpt-image-2 from those renders. The price comes from the server.
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from 'react'
import { assistant, gveretLevin, suezOne } from '@/app/fonts'
import Fit from './Fit'
import Cover from './Cover'
import BookCoverTemplate from '@/components/BookCoverTemplate/BookCoverTemplate'
import defaultStyle from '@/app/wedding/[weddingId]/viewer/defaultStyle'
import { lookCover } from '@/lib/coverLooks'
import { COVERS, EVENTS, NAME_MAX, coversFor } from '@/lib/numa'
import { startStory } from './storyScroll'
import './landing.css'

const REAL = '/numa/real'
const ART = '/numa/art'
const SAMPLE_NAME = 'נועם'
const PHOTO = 'photo'

// Six pages of the Jerusalem theme as the viewer pages them: each blessing's words, then its photo.
const LEAVES = [
    { alt: 'עמוד בספר: הברכה של אמא ואבא', title: 'אמא ואבא כתבו.', text: 'הברכה מקבלת עמוד משלה.' },
    { alt: 'עמוד בספר: התמונה של אמא ואבא עם נועם', title: 'והתמונה מולה.', text: 'עמוד שלם, בתוך שער ירושלמי.' },
    { alt: 'עמוד בספר: הברכה של סבתא רחל', title: 'סבתא כתבה.', text: 'והמילים שלה נשארות.' },
    { alt: 'עמוד בספר: התמונה של סבתא רחל עם נועם', title: 'והחיבוק.', text: 'כותבים מהטלפון, בלי אפליקציה.' },
    { alt: 'עמוד בספר: הברכה של סבא יוסף', title: 'סבא התרגש.', text: 'גם מי שלא הגיע, כותב מרחוק.' },
    { alt: 'עמוד בספר: התמונה של סבא יוסף עם נועם', title: 'והוא יגדל.', text: 'המילים נשארות בגיל הזה.' },
]

const STEPS = [
    { mark: 'א', title: 'פותחים ספר', text: 'שם, כריכה ותאריך. בחינם, בלי מייל ובלי סיסמה.', shots: [['screen-open-name', 'מסך פתיחת הספר: כותבים את שם החוגג']] },
    { mark: 'ב', title: 'שולחים קישור אחד', text: 'כל אחד כותב ומעלה תמונה, ומיד רואה את העמוד שלו.', shots: [['screen-guest-write', 'המסך של האורח: כותבים ברכה ומוסיפים תמונה'], ['screen-guest-done', 'אחרי השליחה: העמוד של האורח בספר']] },
    { mark: 'ג', title: 'רואים הכל, ורק אז משלמים', text: 'מדפדפים, מתקנים טעות, מורידים ברכה. מ־10 ברכות מאשרים להדפסה.', shots: [['screen-book-page', 'מסך הספר שלכם: מדפדפים עמוד אחר עמוד'], ['screen-blessings', 'מסך הברכות: מתקנים, מחליפים תמונה ומורידים']] },
]

const PROMISES = [
    ['share', 'קישור אחד לכולם', 'שולחים בוואטסאפ, כותבים מהטלפון.'],
    ['edit', 'אתם העורכים', 'ברכה לא מתאימה? יורדת בלחיצה, לפני ההדפסה.'],
    ['pay', 'משלמים בסוף', 'מ־10 ברכות, אחרי שראיתם את כל הספר.'],
    ['home', 'עד הבית', 'בערך 14 ימי עסקים מהאישור.'],
]

const FAQ = [
    ['צריך להוריד אפליקציה?', 'לא. שולחים קישור בוואטסאפ, וכל אחד כותב ומעלה תמונה מהטלפון.'],
    ['ומה עם סבא וסבתא?', 'מישהו מהמשפחה כותב בשבילם, או מצלם ברכה שכתבו ביד. גם היא נכנסת לספר.'],
    ['מתי משלמים?', 'פותחים בחינם. משלמים רק כשיש לפחות 10 ברכות, ראיתם את הספר ואישרתם להדפסה.'],
    ['ואם מישהו כתב משהו לא מתאים?', 'רואים כל ברכה, ומורידים אותה בלחיצה לפני שמשהו מודפס.'],
    ['אפשר להתחיל לפני האירוע?', 'כן, והכי טוב כבר בשבוע שלפני. מי שלא מגיע כותב מרחוק.'],
    ['כמה זמן עד שהספר מגיע?', 'בערך 14 ימי עסקים מהאישור, עד הבית.'],
    ['מה עם התמונות שלנו?', 'הן משמשות רק לספר שלכם ולא מתפרסמות בשום מקום.'],
]

/** A cover with the typed name on it: the photo one, or one a new book can open with. */
function SampleCover({ look, name }) {
    if (look !== PHOTO) return <Cover cover={look} name={name} eventType='bar_mitzvah' />
    const settings = { ...defaultStyle, ...lookCover({ look: 'bleed', tone: 'night', name, art: `${REAL}/cover-photo.jpg`, withPhoto: true }) }
    return (
        <Fit className='cover' role='img' aria-label={`כריכה לדוגמה עם תמונה, ${name}`}>
            {(w, h) => <BookCoverTemplate wedding={{ eventType: 'bar_mitzvah' }} styleSettings={settings} scaledWidth={w} scaledHeight={h} />}
        </Fit>
    )
}

function NameField({ name, setName, go, placeholder }) {
    return <input className='field' maxLength={NAME_MAX} autoComplete='off' placeholder={placeholder} aria-label='השם לכריכה' value={name}
        onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') window.location.assign(go) }} />
}

export default function Landing({ price, openPath = '/numa/open' }) {
    const root = useRef(null)
    const [name, setName] = useState('')
    const [look, setLook] = useState(PHOTO)
    const [event, setEvent] = useState('bar_mitzvah')
    useEffect(() => startStory(root.current), [])

    const typed = name.trim()
    const shown = typed || SAMPLE_NAME
    const go = typed ? `${openPath}?name=${encodeURIComponent(typed)}` : openPath
    const fonts = { '--display': suezOne.style.fontFamily, '--hand': gveretLevin.style.fontFamily, '--body': assistant.style.fontFamily }

    return (
        <div className='numa' ref={root} dir='rtl' style={fonts}>
            <header>
                <a className='logo' href='#top'><img src='/logo-wt.png' alt='Wedding Tales' width='640' height='228' /></a>
                <a className='to-price' href='#price'>{price} ₪ · משלמים בסוף</a>
            </header>

            <section className='hero' id='top'>
                <h1><img src={`${ART}/title.webp`} alt='כל מי שאוהב אותו. בספר אחד.' width='1100' height='523' /></h1>
                <p className='sub'>ספר ברכות מודפס לבר מצווה, לבת מצווה ולחתונה</p>
                <div className='book'><SampleCover look={look} name={shown} /></div>
                <div className='looks' role='group' aria-label='עיצוב הכריכה'>
                    {[PHOTO, ...coversFor('bar_mitzvah')].map(id => (
                        <button key={id} type='button' aria-pressed={look === id} onClick={() => setLook(id)}>{id === PHOTO ? 'עם תמונה' : COVERS[id].label}</button>
                    ))}
                </div>
                <NameField name={name} setName={setName} go={go} placeholder='איך קוראים לחוגג?' />
                <a className='btn' data-open href={go}>לפתוח את הספר של {shown}</a>
                <p className='price'>כריכה קשה <b>{price} ₪</b> · משלמים בסוף</p>
                <p className='hand'>{look === PHOTO ? 'את התמונה מוסיפים אחרי שפותחים.' : 'ככה הספר נפתח, ותמונה מוסיפים כשרוצים.'}</p>
            </section>

            <section className='story' id='inside' aria-label='דפדוף בספר'>
                <div className='stage'>
                    <div className='caps' aria-live='polite'>
                        <div className='cap on'><b>פותחים את הספר.</b><span>העמודים בעיצוב ירושלים.</span></div>
                        {LEAVES.map(l => <div className='cap' key={l.title}><b>{l.title}</b><span>{l.text}</span></div>)}
                    </div>
                    <div className='flip'>
                        <div className='leaf' style={{ zIndex: LEAVES.length + 1 }}><SampleCover look={look} name={shown} /></div>
                        {LEAVES.map((l, i) => (
                            <div className='leaf' key={l.title} style={{ zIndex: LEAVES.length - i }}>
                                <img src={`${REAL}/theme-${i + 1}.webp`} alt={l.alt} width='900' height='900' />
                            </div>
                        ))}
                    </div>
                    <p className='sample'>ספר לדוגמה. נועם והאורחים בדויים.</p>
                </div>
            </section>

            <section className='how' id='how'>
                <h2>פותחים בחינם.<br />משלמים בסוף.</h2>
                {STEPS.map(s => (
                    <article className='step' key={s.mark}>
                        <header><i>{s.mark}</i><h3>{s.title}</h3></header>
                        <p>{s.text}</p>
                        <div className={`phones n${s.shots.length}`}>
                            {s.shots.map(([file, alt]) => <figure className='phone' key={file}><img src={`${REAL}/${file}.webp`} alt={alt} loading='lazy' width='600' height='1200' /></figure>)}
                        </div>
                    </article>
                ))}
            </section>

            <section className='covers' id='covers'>
                <h2>איזו כריכה שלכם?</h2>
                <div className='looks' role='group' aria-label='סוג האירוע'>
                    {EVENTS.map(e => <button key={e.id} type='button' aria-pressed={event === e.id} onClick={() => setEvent(e.id)}>{e.label}</button>)}
                </div>
                <div className='shelf'>
                    {coversFor(event).map(id => (
                        <figure key={id}><Cover cover={id} name={shown} eventType={event} /><figcaption>{COVERS[id].label}</figcaption></figure>
                    ))}
                </div>
                <div className='own'>
                    <figure className='phone'><img src={`${REAL}/screen-cover-choice.webp`} alt='מסך בחירת הכריכה: תמונה משלכם, מסגרת וצבע' loading='lazy' width='600' height='1298' /></figure>
                    <div>
                        <h3>ותמונה משלכם על הכריכה</h3>
                        <p>אחרי שפותחים, מעלים תמונה ובוחרים איך היא תשב: מלאה, בעיגול, בקשת, או כשהשם מאחוריה.</p>
                    </div>
                </div>
            </section>

            <section className='promises'>
                {PROMISES.map(([icon, title, text]) => (
                    <div key={icon}><img src={`${ART}/icon-${icon}.webp`} alt='' loading='lazy' width='300' height='300' /><h3>{title}</h3><p>{text}</p></div>
                ))}
            </section>

            <section className='price-card' id='price'>
                <div className='plate'>
                    <p className='hand'>ספר אחד. הכל בפנים.</p>
                    <b className='sum'>{price} ₪</b>
                    <ul>
                        <li>כריכה קשה, 30×30</li>
                        <li>עמוד לכל אורח</li>
                        <li>משלוח עד הבית</li>
                        <li>משלמים רק אחרי שראיתם הכל</li>
                    </ul>
                    <a className='btn' data-open href={go}>לפתוח את הספר בחינם</a>
                </div>
            </section>

            <section className='art'>
                <img src={`${ART}/gift.webp`} alt='סבתא קושרת סרט על ספר הברכות. על הפתק: מתנה מכל מי שאוהב אותך' loading='lazy' width='1100' height='1375' />
                <div>
                    <h2>פותחים ספר במתנה?</h2>
                    <p>סבא וסבתא או החברים פותחים את הספר ושולחים לכולם. המשפחה מקבלת אותו מלא.</p>
                    <a className='btn' data-open href={go}>לפתוח ספר במתנה</a>
                </div>
            </section>

            <section className='art night'>
                <img src={`${ART}/night.webp`} alt='האירוע נגמר בלילה. הספר נשאר.' loading='lazy' width='1100' height='1375' />
                <div>
                    <p>ופותחים אותו שוב בכל יום הולדת.</p>
                    <a className='btn gold' data-open href={go}>לפתוח את הספר של {shown}</a>
                </div>
            </section>

            <section className='faq' id='faq'>
                <h2>שאלות ותשובות</h2>
                {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
            </section>

            <footer>
                <a className='logo' href='#top'><img src='/brand/logo-on-dark.png' alt='Wedding Tales' loading='lazy' /></a>
                <p><a href='/terms'>תקנון</a> · <a href='/privacy'>פרטיות</a></p>
            </footer>

            <div className='bar'>
                <div className='in'>
                    <NameField name={name} setName={setName} go={go} placeholder='השם לכריכה' />
                    <a className='btn' data-open href={go}>לפתוח את הספר</a>
                </div>
            </div>
        </div>
    )
}
