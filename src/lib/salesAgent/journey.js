// src/lib/salesAgent/journey.js
//
// The customer journey, written down.
//
// Before this file the agent had one prompt describing a five-step
// funnel and improvised the rest. That produces a competent salesperson
// with no memory of what good looks like at each moment: it will pitch
// packages to someone who has not said what event they are having, or
// ask another qualifying question to someone who has just asked for the
// payment link.
//
// So each stage gets a written brief — one goal, a short list of what to
// do, and a shorter list of what not to. Only the brief for the lead's
// CURRENT stage is injected, which keeps the prompt small and, more
// importantly, keeps the agent from reading nine sets of instructions
// and averaging them.
//
// This file is also the thing to edit when a conversation goes badly.
// The A/B test in experiments.js answers "which opening wins" over
// months; this answers "what should have happened in message four" and
// can be fixed the same afternoon.

// ── Things worth giving away ────────────────────────────────────────
//
// A sales agent that only ever asks is a nuisance. These are real,
// specific and useful to a parent planning an event, and they cost
// nothing to give. They also happen to fix the product's weakest point:
// a book is only as good as the number of guests who actually wrote in
// it, and most of these raise that number.
//
// Deliberately phrased as suggestions, never as statistics. "Doubles
// your blessings" would be an invented claim, and the whole design of
// this agent is that it never invents.
export const VALUE_TIPS = [
    {
        id: 'poster_placement',
        when: 'אחרי שסגרו, או כשמישהו שואל איך גורמים לאורחים באמת לכתוב',
        text: 'שווה למקם את השלט ליד הכיבוד או בכניסה, לא ליד שולחן המתנות. שם אנשים עומדים כמה דקות ממילא.',
    },
    {
        id: 'mc_reminder',
        when: 'תכנון האירוע, או שאלה על כמה ברכות מגיעות בפועל',
        text: 'אם המנחה או הדיג׳יי מזכיר את זה פעם אחת באמצע הערב, זה עושה הבדל גדול יותר מכל שילוט.',
    },
    {
        id: 'family_group',
        when: 'לפני האירוע, במיוחד כשיש משפחה גדולה',
        text: 'אפשר לשלוח את הקישור בקבוצת הוואטסאפ המשפחתית יום לפני. מי שלא יגיע עדיין יכול לכתוב.',
    },
    {
        id: 'after_event',
        when: 'כששואלים מה קורה אם שכחו, או אחרי האירוע',
        text: 'הקישור נשאר פתוח גם אחרי האירוע, אז מי שפספס משלים מהבית ואפשר להוסיף ברכות עוד כמה ימים.',
    },
    {
        id: 'timing',
        when: 'כשהאירוע קרוב ויש לחץ של זמן',
        text: 'אחרי התשלום מגיע מייל עם קישור לאורחים ושלט QR להדפסה, ככה שגם אירוע בעוד שבוע הוא ריאלי.',
    },
    {
        id: 'panel_fixes',
        when: 'כשחוששים מה האורחים יכתבו, משגיאות כתיב או מברכות מביכות',
        text: 'שום דבר לא נכנס לספר בלי שראיתם אותו. בפאנל מאשרים כל ברכה, מתקנים שגיאות כתיב ומסדרים את הסדר, ורק אז זה הולך לדפוס.',
    },
    {
        id: 'older_guests',
        when: 'כשמזכירים סבא וסבתא או אורחים מבוגרים שקשה להם עם טלפון',
        text: 'לסבא וסבתא לא צריך טלפון חכם. מישהו צעיר במשפחה יושב לידם דקה, וכותב את הברכה שלהם מהטלפון שלו, עם תמונה משותפת.',
    },
]

// The one tip that fits THIS message, or null. Chosen only from what the
// customer actually wrote. The calendar and the stage used to choose one too,
// so almost every reply ended with advice nobody asked for (30.11).
const TIP_TRIGGERS = [
    { id: 'older_guests', re: /סבא|סבתא|מבוגר|קשיש|לא\s+יודע(?:ים|ת)?\s+להשתמש|לא\s+מסתדר(?:ים|ת)?\s+עם/ },
    { id: 'panel_fixes', re: /שגיא|כתיב|מביך|מה\s+יכתבו|יכתבו\s+שטויות|לשלוט|לאשר/ },
    { id: 'after_event', re: /שכח|פספס|אחרי\s+האירוע|האירוע\s+כבר|עבר\s+כבר|כבר\s+היה/ },
    { id: 'mc_reminder', re: /כמה\s+ברכות|באמת\s+יכתבו|יכתבו\s+בכלל|אנשים\s+לא\s+כותבים|ישתפו\s+פעולה/ },
    { id: 'family_group', re: /משפחה\s+גדולה|הרבה\s+אורחים|חו"?ל|לא\s+יגיע|בחו״ל|מחו"ל/ },
    { id: 'timing', re: /דחוף|בעוד\s+שבוע|נספיק|יספיק|מהר|בזמן\s+ל/ },
]

export function pickValueTip({ stage = 'new', text = '' } = {}) {
    const byId = id => VALUE_TIPS.find(v => v.id === id) || null
    const value = String(text || '')
    const asked = value && TIP_TRIGGERS.find(t => t.re.test(value))
    if (asked) return byId(asked.id)
    // After payment the stage brief itself asks for the tip that brings guests.
    return stage === 'closed_won' ? byId('poster_placement') : null
}

// ── The journey ─────────────────────────────────────────────────────
export const JOURNEY = {
    new: {
        title: 'הודעה ראשונה',
        goal: 'שירגיש שקיבל משהו שווה כבר מההודעה הראשונה, לא שנכנס לתשאול',
        do: [
            'ענה על מה ששאלו, במלואו. זה הדבר היחיד שחובה שיקרה כאן.',
            'משפט אחד על מה מקבלים בסוף, ותשובה מלאה על מה ששאל. זה הערך. לא קישורים.',
            'שאלה קלה אחת מותרת בסוף, אם היא טבעית. "לאיזה אירוע ומתי בערך?" נחשב שאלה קלה אחת.',
        ],
        avoid: [
            'לפתוח בשאלה לפני שנתת משהו',
            'לחזור על שאלה שלא נענתה',
            'לשאול יותר משאלה אחת',
            'לפתוח בברכות ארוכות',
        ],
    },
    engaged: {
        title: 'מכירים את האירוע',
        goal: 'להראות איך המוצר מתאים לאירוע ולפתור את השאלות לפני החלטה',
        do: [
            'ענה למה שהוא כתב. פרט שמסר מקבל אישור קצר, בלי שבחים ובלי לחזור עליו.',
            'כשסוג האירוע ידוע, אפשר להראות את חוויית האורח בדוגמה ולברר רק מה שחסר. שאלת מחיר נענית מיד; אין בקשת הזמנה אוטומטית.',
            'שם החוגג/ת מופיע כשהוא דרוש להבנה, לא בכל הודעה.',
        ],
        avoid: ['לפרט רשימת תכונות', 'לשלוח שוב אותה דוגמה', 'לחזור על מחירים שכבר נאמרו', 'להניח שסוג האירוע מוכיח מוכנות לקנות', 'יותר משני משפטים'],
    },
    demo_sent: {
        title: 'ראה את הדמו',
        goal: 'לעבור מהתרשמות להחלטה',
        do: [
            'אל תניח שהלקוח ראה את הדוגמה רק בגלל תווית השלב. קודם צריך ראיית מסירה או התייחסות מפורשת שלו.',
            'ענה למה שחסר לו בהחלטה. סוג אירוע ותאריך אינם בחירת חבילה; אין קישור תשלום עד שביקש להתקדם ובחר חבילה.',
        ],
        avoid: ['ללחוץ לפני שהוא הגיב לדמו', 'לשאול "רוצה שאסביר על החבילות?" כשהוא כבר ראה מחירים', 'שתי שאלות בהודעה אחת', 'לפרט זמני הפקה ולוגיסטיקה שלא שאלו עליהם'],
    },
    offer_sent: {
        title: 'ראה מחירים והתבקש להזמין',
        goal: 'תשובה. כן, לא, או מה עוצר',
        do: [
            'שאלה שלו נענית ישירות. אל תחזור אוטומטית לבקשת הזמנה אחרי כל תשובה; פתור קודם את החסם שהעלה.',
            'אם הוא מהסס בלי להגיד למה, שאלה אחת: המחיר או החשש איך זה ייצא. תשובה אחת מהשתיים, והמערכת יודעת מה לעשות איתה.',
        ],
        avoid: ['להוריד מחיר', 'להוסיף עוד תכונות למי שכבר ראה מחיר', 'להמציא דחיפות', 'לשאול על סגנון האירוע, על כמות אורחים או על מה "מעניין יותר"'],
    },
    objection: {
        title: 'התנגדות',
        goal: 'להבין מה באמת עומד מאחורי זה, ולא לנצח בוויכוח',
        do: [
            'ענה להתנגדות המסוימת בעזרת עובדות מאושרות. בקשת זמן אינה התנגדות מחיר, ושתיהן אינן הסכמה לקישור תשלום.',
        ],
        avoid: ['להתווכח', 'לחזור על אותם יתרונות בניסוח אחר', 'להציע הנחה שלא קיימת'],
    },
    commit_later: {
        title: 'הבטיח לחזור',
        goal: 'לשמור על הדלת פתוחה בלי ללחוץ',
        do: ['אשר בשורה אחת', 'אם הוא כותב עכשיו על תשלום, מחיר, עיצוב או כל פרט אחר, ענה על זה', 'שאל מתי נוח שנחזור רק אם עוד לא אמר, ותכבד את התאריך'],
        avoid: ['לומר שאין לחץ או שיש מספיק זמן', 'לנסות לסגור עכשיו בכל זאת', 'לשלוח עוד חומר "רק כדי שיהיה"'],
    },
    ready_to_pay: {
        title: 'מוכן לשלם',
        goal: 'להסיר כל חיכוך בין הרגע הזה לתשלום',
        do: [
            'תווית השלב אינה הוכחה לבחירת חבילה או מוכנות. פעל לפי בקשת הלקוח הנוכחית והבחירה המפורשת שלו.',
            'אם כבר קיבל קישור, ענה לשאלה או לתקלה לפני כל פעולה נוספת. שלח אותו שוב רק אם ביקש.',
        ],
        avoid: ['לשאול עוד שאלות', 'להציע שדרוג עכשיו', 'לשלוח שלושה קישורים'],
    },
    closed_won: {
        title: 'שילם',
        goal: 'אתה כבר לא מוכר. עכשיו מרגיעים ומכינים.',
        do: ['הסבר בקצרה מה השלב הבא', 'זה הרגע הכי טוב לתת טיפ שיגרום ליותר אורחים לכתוב'],
        avoid: ['למכור עוד משהו', 'להיעלם'],
    },
    closed_lost: {
        title: 'לא נסגר',
        goal: 'לסיים יפה. אנשים חוזרים.',
        do: ['סגור מעגל בחום ובקצרה', 'השאר דלת פתוחה בלי תנאים'],
        avoid: ['ניסיון אחרון', 'להישמע נעלב'],
    },
}

export function journeyFor(stage) {
    return JOURNEY[stage] || JOURNEY.new
}

/**
 * The brief for where this lead actually is, plus at most ONE tip — the
 * one pickValueTip chose for this turn. Only one stage is ever injected:
 * handing the model all nine produces an agent that averages them, and
 * handing it eight tips produced an agent that recited three.
 */
export function journeyBlock(stage, { tip = null } = {}) {
    const j = journeyFor(stage)
    const tipBlock = tip
        ? `
## משהו שווה לתת לו עכשיו, בחינם
${tip.text}
תשלב את זה במשפט אחד, במילים שלך, רק אם זה חלק מהתשובה למה שהוא שאל. לא כטיפ מספר אחת, לא כרשימה, ולא אם כבר אמרת לו את זה.
`
        : ''
    return `## איפה אתה נמצא בשיחה הזאת: ${j.title}
המטרה שלך עכשיו: ${j.goal}
תעשה:
${j.do.map(d => `- ${d}`).join('\n')}
אל תעשה:
${j.avoid.map(d => `- ${d}`).join('\n')}
${tipBlock}`
}

// ── Language quality ────────────────────────────────────────────────
//
// "No spelling mistakes" is not something a prompt can promise, but most
// of what reads as sloppy in Hebrew here is a small, closed set: brand
// and product terms written inconsistently, and the model reaching for a
// word it is unsure how to spell instead of a simpler one it knows.
//
// So: pin the terms, and give it an explicit escape hatch. A short
// correct sentence beats a long one with a wrong word in it.
export const TERMS = [
    'Wedding Tales (באנגלית תמיד, לא בתעתיק עברי)',
    'ספר הברכות',
    'בר מצווה · בת מצווה (שתי מילים, עם ו׳)',
    'ברכה · ברכות',
    'כריכה קשה',
    'שלט QR (להדפסה)',
    'עמוד האורחים',
]

export const LANGUAGE_RULES = `## עברית נקייה
כתוב עברית תקנית ומדויקת. ההודעות האלה מייצגות עסק, וטעות כתיב אחת
מוזילה את כל מה שנאמר לפניה.
- אם אתה לא בטוח באיות של מילה, תנסח מחדש עם מילה שאתה בטוח בה.
  משפט קצר ונכון עדיף על משפט מרשים עם שגיאה.
- שמור על איות אחיד למונחים שלנו:
${TERMS.map(t => `  · ${t}`).join('\n')}
- בלי קיצורים מסורבלים, בלי כתיב מדובר ("איזה" במקום "אילו" זה בסדר,
  "בייסיקלי" לא).
- מספרים וסכומים בספרות: 190 שח, לא "מאה ותשעים".
- קרא את המשפט שלך פעם אחת לפני שאתה שולח. אם הוא נשמע כמו תרגום, שכתב אותו.
`

export default { JOURNEY, VALUE_TIPS, journeyBlock, journeyFor, pickValueTip, LANGUAGE_RULES }
