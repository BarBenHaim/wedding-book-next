// src/lib/salesAgent/catalog.js
//
// THE single source of truth for every FACT the WhatsApp sales agent is
// allowed to state: packages, prices, add-ons, links, delivery times.
//
// Why it lives in one small pure module: an LLM will happily invent a
// price or a delivery window if the prompt is vague, and a wrong number
// sent to a customer is a real commitment. So the agent never "knows"
// commercial facts — they are injected into its system prompt from here
// on every single call, and the prompt forbids stating anything not on
// this list. Change a price here and the bot changes with it, with no
// prompt editing and no redeploy of anything else.
//
// These values mirror the live landing page (public/lp.html) and the
// live WooCommerce products as of August 2026. If you change one, change
// it in BOTH places — tests/salesAgent.test.js asserts the shape but it
// cannot know what the shop charges.

// The sales page is the funnel now (22.11): the visitor types the event
// and the name there, which sets the cookie that names the book, and only
// then goes to checkout. So the link the bot sends a lead is the PAGE,
// not a checkout. The direct deposit checkout skips the naming step; it is
// the fallback for someone who cannot get through the page, never the
// default. One constant, so a change of address is one edit.
export const SALES_LINKS = Object.freeze({
    page: 'https://weddingtales.co.il/',
    depositCheckout: 'https://weddingtales.co.il/checkout/?add-to-cart=6271&wt_dep=1',
})

// The book opens free, with no card, on the app's own start page. One constant, one address.
// Who starts free (the owner, 8.12.2026: everyone who writes): they get the link and pay nothing until the
// book is approved for print. Not a brit, which the start page does not have: it keeps the hand-made
// sample cover and pays in two steps at the shop.
export const FREE_START = Object.freeze({ link: 'https://app.weddingtales.co.il/start' })
// 22.12.2026, the owner: the bot no longer sends anyone to open a free book ("אני לא רוצה שתשלח יותר
// לאנשים לפתוח ספר ברכות בחינם"), and the other events are sold like the bar/bat mitzvah: the example
// book to look at, the price when asked, an order goes through the checkout. The free-book code below is
// kept, switched off. WT_FREE_BOOK=on brings it back (only the owner decides that).
export const startsFree = eventType => process.env.WT_FREE_BOOK === 'on' && eventType !== 'brit'

// The printed book is paid in two steps: a deposit today, the balance only
// when the book is ready and the customer approved it for print. The total
// is 690 (since 4.12.2026, was 990). Full refund until print approval. After payment everything is
// automatic (an e-mail with the guest link, a printable QR sign and the
// personal-area link), so nothing here may promise manual work.
export const DEPOSIT = Object.freeze({
    amount: 90,
    balance: 600,
    refund: 'החזר מלא עד אישור ההדפסה',
})

export const BUSINESS = {
    brand: 'Wedding Tales',
    // What the bot calls the human it is handing over to. "לורד" was
    // hardcoded here for a while and went out to real customers, which
    // reads exactly as unprofessional as it sounds: it is a handle, not
    // a name a business uses about itself.
    //
    // Env-driven so it can be set without a deploy, and null-safe: with
    // nothing set the copy says "מישהו מהצוות", which is true, neutral
    // and survives somebody else answering the phone.
    ownerName: process.env.SALES_AGENT_OWNER_NAME || null,
    product: 'ספר ברכות — האורחים סורקים QR, כותבים ברכה ומעלים תמונה, והכול נארג לספר מזכרת',
    whatsapp: 'https://wa.link/rduj2s',
    // Both used to point at app.weddingtales.co.il landing pages that no
    // longer sell. Kept as fields because other code may read them.
    landing: SALES_LINKS.page,
    infoPage: SALES_LINKS.page,
    shop: 'https://weddingtales.co.il',
}

// The live demo — the strongest sales asset there is. The agent is told to
// send it early, because a parent who writes a blessing on their own phone
// has already imagined their own event. `link` is the one address a lead
// gets: a page that opens a sample book to flip and the guest's blessing page.
// Until 30.11.2026 this pointed at an event that had been deleted.
// 13.12.2026: the sample bar mitzvah of נועם, opened through /start with blessings sent as guests.
const DEMO_EVENT = 'https://app.weddingtales.co.il/wedding/4ETlgyKb9k20lohkrNo1'
export const DEMO = {
    link: 'https://app.weddingtales.co.il/demo',
    // A birthday lead gets its own sample: the birthday page (a book to flip through and a
    // blessing to try from the phone). No stands and no QR at an event.
    birthdayLink: 'https://app.weddingtales.co.il/birthday',
    blessingPage: `${DEMO_EVENT}/photo?dv=book`,
    sampleBook: `${DEMO_EVENT}/book/89dc96eb-ebac-4f79-8ddf-f3b890fadb62`,
    label: 'ספר לדוגמה לדפדוף, וכתיבת ברכה מהטלפון כמו אורח',
}

// Bar mitzvah is the commercial focus (see the landing page). The same
// two packages serve every event type; only the wording changes.
//
// There used to be a third, "פרימיום מלכותי" at 1,490 - it never existed on
// the live site, and on 19.9 the bot quoted it to a real customer as if it
// did. Removed at Lord's instruction the same day. A package the shop does
// not sell is a price the bot must not say.
export const PACKAGES = [
    {
        id: 'printed',
        name: 'ספר מודפס',
        price: 690,
        wasPrice: 990,
        // What the bot sends a lead: the sales page (name first, then
        // checkout). `depositCheckout` is the direct link that skips the
        // naming step; `price` stays the total.
        checkout: SALES_LINKS.page,
        depositCheckout: SALES_LINKS.depositCheckout,
        deposit: DEPOSIT.amount,
        balance: DEPOSIT.balance,
        pitch: 'מזכרת שעוברת מדור לדור',
        // The one to steer toward — it is what most families buy and it
        // is the only package that produces the physical object the whole
        // pitch is about.
        recommended: true,
        includes: [
            'שלט QR להדפסה',
            'עמוד אורחים, ללא הגבלת ברכות ותמונות',
            'ספר דיגיטלי וקובץ PDF להורדה',
            'ספר מודפס בכריכה קשה 22x22',
            'כל הברכות והתמונות בפנים',
            'משלוח עד הבית — כלול',
        ],
    },
]

export const ADDONS = [
    { name: 'עותק מודפס נוסף', price: 290 },
    { name: 'פוסטר A2 מוקשח לעמדה', price: 180 },
    { name: 'הפקת אקספרס', price: 190 },
]

// Which event a message is about: the one on the record. A message only counts while the record has none.
export const recordedEvent = (recorded, ...named) => (recorded && recorded !== 'other' ? recorded : named.find(Boolean) || null)

// The owner, 8.12.2026: stands are not part of an order (they were from 30.11). They are a paid
// add-on, said only to whoever asks. Kept out of ADDONS: its sums would let the old 990 back in.
export const STANDS = { name: '12 מעמדים שולחניים', price: 300 }
const STANDS_TALK = `מעמדים: ${STANDS.name} הם תוספת בתשלום של ₪${STANDS.price}, ולא כלולים במחיר הספר. לא מציעים אותם מיוזמה. מי ששואל עליהם: אומרים את זה. כל פרט אחר עליהם (מועד, מראה, תשלום) מעבירים לאדם.`

// The owner, 4.12.2026: the first step costs nothing. Whoever sends the celebrant's name and a photo gets a
// personal sample cover, free and without commitment. Bar sends it himself: no time is promised.
// Since 8.12.2026 only where the free book is not offered (startsFree).
const COVER_FACT = 'אפשר לקבל בחינם, בלי התחייבות, כריכה אישית לדוגמה: שולחים שם החוגג/ת ותמונה, וחוזרים אליכם עם כריכה מוכנה. לא מבטיחים שעה מדויקת.'

const PRICE_FACT = `הספר המודפס עולה ${PACKAGES[0].price} ₪ בסך הכול (עד ה-4.12.2026 הוא עלה ${PACKAGES[0].wasPrice} ₪). משלמים מקדמה של ${DEPOSIT.amount} ₪ היום, ואת ${DEPOSIT.balance} ₪ הנוספים רק כשהספר מוכן והלקוח אישר אותו להדפסה.`
// The same price for whoever opened a free book: nothing up front. The two steps are the shop's.
const FREE_PRICE_FACT = `הספר המודפס עולה ${PACKAGES[0].price} ₪ בסך הכול (עד ה-4.12.2026 הוא עלה ${PACKAGES[0].wasPrice} ₪). מי שפתח ספר בחינם משלם רק כשהספר מוכן ואושר להדפסה. מי שמזמין ישר בעמוד ההזמנה משלם ${DEPOSIT.amount} ₪ היום, ואת ${DEPOSIT.balance} ₪ הנוספים רק באישור ההדפסה.`

// What the shop publishes: unlimited blessings and photos, one page for every blessing.
export const PAGES_FACT = 'אין מכסת עמודים: אוספים ברכות ותמונות בלי הגבלה, וכל ברכה מקבלת עמוד משלה.'
// One photo per blessing. The length is blessingMaxChars, set per book from the admin (up to 900 and
// more); the owner, 9.12: do not present it as a tight limit.
export const BLESSING_FACT = 'אורך הברכה לא בעיה: אפשר להגדיל אותו בספר שלכם עד 900 תווים. בכל ברכה יש תמונה אחת, ולעוד תמונה שולחים ברכה נוספת.'
// The owner, 9.12.2026: a chromo album, hard cover, square 22x22; 30x30 for +100 ₪. Said ONLY to whoever
// asks about size, measures or paper quality, never offered.
export const SIZE_UPGRADE = { size: '30x30', price: 100 }
export const SIZE_FACT = `הספר הוא אלבום כרומו איכותי בכריכה קשה, ריבועי, בגודל 22x22 ס״מ. אפשר להגדיל אותו ל-${SIZE_UPGRADE.size} ס״מ בתוספת ${SIZE_UPGRADE.price} ₪.`
const SIZE_TALK = `גודל ואיכות: ${SIZE_FACT} אומרים את זה רק למי ששואל על גודל, מידות או איכות הנייר. את ההגדלה לא מזכירים מיוזמה.`
const BUILD_FACT = 'בונים את הספר באתר: בוחרים סוג אירוע, מקלידים את השם, ועוברים לתשלום.'
const AFTER_PAYMENT_FACT = 'אחרי התשלום הכול אוטומטי: מגיע מייל עם קישור לאורחים, שלט QR להדפסה וקישור לאזור האישי.'

// Answers to the questions that actually come up. The agent may quote
// these; anything outside this list is a handoff, not a guess.
export const FACTS = [
    'האורחים לא מורידים שום אפליקציה — סריקת QR פותחת עמוד בדפדפן, כותבים, מעלים תמונה, שולחים.',
    'אין הגבלה על מספר הברכות והתמונות, גם באירוע של 500 אורחים.',
    PAGES_FACT,
    BLESSING_FACT,
    SIZE_TALK,
    'יש פאנל ניהול: מאשרים כל ברכה, מתקנים שגיאות כתיב, בוחרים תמונות ומסדרים את הסדר — ורק אז לדפוס.',
    PRICE_FACT,
    COVER_FACT,
    'עד אישור ההדפסה אפשר לקבל החזר מלא. הספר הדיגיטלי כלול בספר המודפס.',
    BUILD_FACT,
    AFTER_PAYMENT_FACT,
    STANDS_TALK,
    'הספר המודפס יוצא לדפוס אחרי שסוגרים את הברכות ומגיע עד הבית תוך 14 ימי עסקים. יש מסלול אקספרס בתוספת תשלום.',
    'לא מדפיסים כלום לפני אישור מלא של הלקוח — רואים כל עמוד, מבקשים תיקונים בלי הגבלה.',
    'אחרי שהספר הודפס אי אפשר להוסיף לו ברכות. לפני ההדפסה, באזור האישי, רואים ועורכים את הברכות והתמונות.',
    'הקישור נשאר פתוח גם אחרי האירוע — מי שפספס משלים מהבית, ואפשר גם להתחיל אחרי שהאירוע כבר עבר.',
    'מתאים לבר מצווה, בת מצווה, חתונה, ברית ויום הולדת — אותה מערכת, עיצוב מותאם לאירוע.',
    'המחירים כוללים מע״מ.',
    'אין היום ספר דיגיטלי בלבד: הספר הדיגיטלי וקובץ ה-PDF כלולים בספר המודפס, בלי תוספת.',
]

// The facts as they apply to one event.
const FREE_START_FACT = `ליום הולדת אפשר להתחיל בחינם ובלי כרטיס אשראי: פותחים את הספר כאן ${FREE_START.link}, כל המשפחה והחברים כותבים ברכה ומוסיפים תמונה, ומשלמים ${PACKAGES[0].price} ₪ רק כשהספר מוכן והמשפחה אישרה אותו להדפסה.`
const FREE_BOOK_FACT = `אפשר לפתוח ספר ברכות בחינם ובלי כרטיס אשראי כאן ${FREE_START.link} ולהתחיל לאסוף ברכות כבר עכשיו. משלמים על הספר המודפס, ורק כשהוא מוכן.`
// No free book, no free sample cover either: a lead is shown the example book, nothing is asked of them.
export const factsFor = eventType => (!startsFree(eventType) ? FACTS.filter(fact => fact !== COVER_FACT) : FACTS.map(fact => {
    if (fact === PRICE_FACT) return FREE_PRICE_FACT
    // A free book is opened in the app, and its link and sign come before any payment.
    if (fact === BUILD_FACT) return 'פותחים את הספר באפליקציה: בוחרים סוג אירוע ומקלידים את השם, בלי כרטיס אשראי.'
    if (fact === AFTER_PAYMENT_FACT) return 'מיד כשפותחים את הספר יש קישור לאורחים, שלט QR להדפסה ואזור אישי.'
    if (fact === COVER_FACT) return eventType === 'birthday' ? FREE_START_FACT : FREE_BOOK_FACT
    return fact
}))

// ── Images the agent is allowed to send ─────────────────────────────
//
// A whitelist, not a capability. The model picks a KEY; the URL is
// resolved here. If the model could name its own URL it would sooner or
// later name one that 404s in front of a customer, or one belonging to
// somebody else's site — and on WhatsApp a broken image is not a broken
// image, it is a failed send that looks like the business is falling
// apart.
//
// These are real spreads from books we actually printed. That matters:
// the single most common objection is "how does it really look", and a
// stock mockup answers it worse than nothing.
const ORIGIN = 'https://app.weddingtales.co.il'

export const MEDIA = {
    // ── The three that answer the questions people actually ask ─────
    //
    // Listed first because the model reads this list in order, and
    // because these three are not more of the same: each answers a
    // different hesitation, and between them they cover most of what
    // stalls a conversation.
    //
    // The screen answers "is this complicated for my guests" - it is the
    // only asset showing the product from the guest's side, on a phone,
    // which is exactly where they will meet it.
    //
    // The cover answers "will it feel like ours" - a name in huge
    // letters over a real photograph lands faster than any sentence
    // about personalisation.
    //
    // The open spread answers "is the printed one worth the difference",
    // which is the specific hesitation sitting between the cheap package
    // and the one that pays.
    upload_screen: {
        url: `${ORIGIN}/imgs/portfolio/shared/upload-screen-book.jpg`,
        caption: 'ככה זה נראה לאורח: סורק QR, כותב ברכה, מוסיף תמונה. בלי אפליקציה ובלי הרשמה',
        when: 'כל אירוע, כששואלים איך זה עובד לאורחים, אם צריך אפליקציה, או חוששים שזה מסובך למבוגרים',
    },
    cover_personalised: {
        url: `${ORIGIN}/imgs/portfolio/shared/cover-personalised.jpg`,
        caption: 'כריכה אמיתית שהפקנו, עם השם והתמונה של החוגג',
        when: 'כששואלים אם הספר מותאם אישית, איך נראית הכריכה, או רוצים לראות שזה באמת שלהם',
    },
    book_open_spread: {
        url: `${ORIGIN}/imgs/portfolio/shared/book-open-spread.jpg`,
        caption: 'ספר פתוח: כל ברכה עם התמונה של מי שכתב אותה',
        when: 'כששואלים איך נראה הספר המוכן מבפנים, או מתלבטים אם הספר המודפס שווה את זה',
    },

    book_bar_mitzvah: {
        url: `${ORIGIN}/imgs/portfolio/bar-mitzvah/cover.jpg`,
        caption: 'ספר בר מצווה שהפקנו, כריכה קשה',
        when: 'בר/בת מצווה, כשרוצים לראות איך הספר נראה מבחוץ',
    },
    pages_bar_mitzvah: {
        url: `${ORIGIN}/imgs/portfolio/bar-mitzvah/spread-1.jpg`,
        caption: 'ככה נראים העמודים מבפנים, ברכה ותמונה בכל עמוד',
        when: 'בר/בת מצווה, כששואלים איך הברכות יושבות בתוך הספר',
    },
    book_wedding: {
        url: `${ORIGIN}/imgs/portfolio/wedding/cover.jpg`,
        caption: 'ספר ברכות מחתונה, כריכה קשה',
        when: 'חתונה, מבט מבחוץ',
    },
    pages_wedding: {
        url: `${ORIGIN}/imgs/portfolio/wedding/spread-1.jpg`,
        caption: 'עמודים מתוך ספר של חתונה',
        when: 'חתונה, מבט מבפנים',
    },
    book_birthday: {
        url: `${ORIGIN}/imgs/sample/birthday-cover.jpg`,
        caption: 'ספר לדוגמה ליום הולדת',
        when: 'יום הולדת, מבט מבחוץ',
    },
    pages_birthday: {
        url: `${ORIGIN}/imgs/sample/birthday-pages.jpg`,
        caption: 'עמודים מספר לדוגמה ליום הולדת',
        when: 'יום הולדת, מבט מבפנים',
    },
}

export const MEDIA_KEYS = Object.keys(MEDIA)

export function findMedia(key) {
    return (typeof key === 'string' && MEDIA[key]) || null
}

// What customers said, as published on the landing pages (lp,
// bar-mitzvah). The bot quotes one line, with the name the site shows,
// at the moments where a stranger's word is worth more than ours: the
// first price objection, the first silent follow-up, the pre-event touch.
export const PROOF = [
    { quote: 'ההורים שלי בכו כשפתחנו את הספר', who: 'רויטל, אמא של דויד' },
    { quote: 'גם סבתא בת ה-82 הסתדרה לבד. קיבלנו יותר מ-200 ברכות', who: 'משפחת מזרחי, בר המצווה של אורי' },
    { quote: 'הזמנו יומיים לפני האירוע. תוך 24 שעות היה פוסטר מעוצב ועמוד פעיל', who: 'אבי, אבא של אריאל' },
    { quote: 'בכינו, צחקנו, והרגשנו כאילו חזרנו לאירוע שוב', who: 'שקד' },
]
export function proofLine(index = 0) {
    const p = PROOF[Math.abs(Number(index) || 0) % PROOF.length]
    return `«${p.quote}» (${p.who})`
}

// The ONLY concession the agent may offer, and only under the conditions
// spelled out in the prompt. Everything else — percentage discounts,
// "special price for you", invented deadlines — is forbidden.
export const CONCESSION = {
    text: 'עותק מודפס נוסף במתנה (שווי ₪290) בסגירה עד {DATE}',
    validDays: 3,
}

// Conversation stages. Order matters: it is the funnel, and the CRM
// reports read it as an ordinal.
export const STAGES = [
    'new', // first contact, nothing known yet
    'engaged', // talking, event type / date surfacing
    'demo_sent', // the live demo link went out
    'offer_sent', // the three packages were presented
    'objection', // price / spouse / timing pushback being worked
    'commit_later', // promised to come back — a real callback is scheduled
    'ready_to_pay', // asked for the payment link
    'closed_won', // payment landed (set by the WooCommerce webhook)
    'closed_lost', // politely closed after the follow-up ladder ran out
    'handoff', // a human owns this conversation now
]

export const TERMINAL_STAGES = ['closed_won', 'closed_lost']

export function findPackage(id) {
    return PACKAGES.find(p => p.id === id) || null
}

export const CATALOG = { BUSINESS, SALES_LINKS, DEPOSIT, DEMO, PACKAGES, ADDONS, FACTS, CONCESSION, PROOF, STAGES, MEDIA }

export default CATALOG
