# קול · מדריך העלאה ל-App Store

האפליקציה היא עטיפת Capacitor סביב אותה אפליקציית ווב (`../public`). השרת נשאר באינטרנט, האפליקציה טוענת אליו.
כל הקוד כאן מוכן. מה שנשאר דורש **Mac עם Xcode** ו**חשבון Apple Developer** (99$ לשנה), ואי אפשר לעשות אותו מכאן.

## לפני שמעלים: 4 דברים בצד השרת (Hostinger)

| | למה |
|---|---|
| **דומיין קבוע.** היום הכתובת היא `aquamarine-porpoise-780206.hostingersite.com`. חברו דומיין משלכם ושימו אותו ב-`KOL_API` (ראו למטה). | האפליקציה "צרובה" על כתובת. אל תשחררו לחנות עם כתובת זמנית. |
| **דיסק קבוע.** המצב מתאפס בכל פריסה מחדש, כלומר חשבונות והקלטות נמחקים. צריך `DATA_DIR` על דיסק שנשמר, או לעבור לשרת עם דיסק (VPS/Fly/Railway). | משתמשים אמיתיים לא יסלחו על חשבון שנעלם. |
| **בדיקת תוכן אמיתית.** הגדירו `ANTHROPIC_API_KEY` וגם `ELEVENLABS_API_KEY` (או `OPENAI_API_KEY`). | אפל דורשת סינון תוכן פוגעני באפליקציה עם תוכן גולשים (סעיף 1.2). במצב mock הסינון בסיסי בלבד. |
| **משתני סביבה:** `SUPPORT_EMAIL` (מופיע ב-/privacy /terms /support), `APPLE_CLIENT_ID=app.kol.voice` (ה-Bundle ID), `ADMIN_KEY` חזק. | נדרשים לדפי החוק ולהתחברות עם Apple. |

חובה לבדוק גם: בדף `/admin` רואים דיווחים (חדש: דיווחי משתמשים ותגובות, עם כפתור חסימה). אפל דורשת שתטפלו בדיווחים תוך 24 שעות.

## מה כבר בנוי באפליקציה (נדרש על ידי אפל)

- **Sign in with Apple** (חובה כי יש גם Google/אימייל), עם Entitlement מוכן.
- **מחיקת חשבון** מתוך האפליקציה: "אני" ← "מחיקת חשבון" (סעיף 5.1.1).
- **דיווח וחסימה** של משתמשים ותגובות, וניהול רשימת חסומים (סעיף 1.2).
- דפי **תנאי שימוש / פרטיות / תמיכה** בעברית: `/terms` `/privacy` `/support`.
- **PrivacyInfo.xcprivacy**, הסבר הרשאת מיקרופון בעברית, שמע ברקע, ללא מעקב.
- אייקון 1024, מסך פתיחה, אייפון בלבד, מצב כהה.
- 5 צילומי מסך בגודל 6.9" (1320×2868) ב-`store/screenshots/`.

## מהמק: מ-0 להעלאה

```bash
cd worlds-mic/native
npm install
KOL_API=https://הדומיין-שלכם npm run sync   # בונה www ומסנכרן ל-Xcode (מריץ גם pod install)
npm run open                                # פותח את Xcode
```

ב-Xcode:
1. בחרו את ה-target **App** ← Signing & Capabilities ← בחרו Team. ודאו ש-**Sign in with Apple** מופיע.
2. אם ה-Bundle ID `app.kol.voice` תפוס, החליפו אותו (גם ב-Xcode, גם ב-`capacitor.config.json`, וגם ב-`APPLE_CLIENT_ID` בשרת).
3. חברו אייפון אמיתי והריצו. **בדקו על מכשיר אמיתי**: הקלטה ושליחה, האזנה עם מתג השקט, כניסה עם Apple, מחיקת חשבון. לא נוסה על מכשיר.
4. Product ← Archive ← Distribute App ← App Store Connect.

בפורטל המפתחים (developer.apple.com): צרו App ID עם היכולת Sign in with Apple. ב-App Store Connect: צרו אפליקציה חדשה עם אותו Bundle ID.

אין Mac? שירות ענן כמו Codemagic בונה ומעלה iOS מהריפו (`codemagic.yaml` כאן הוא תבנית, לא נבדק).

## בטופס App Store Connect

- פרטים, תיאור, מילות מפתח, הערות לבודק: `store/metadata.md`.
- **דירוג גיל:** סמנו שיש תוכן גולשים (User-Generated Content). צפו לדירוג 12+ עד 17+.
- **Privacy Nutrition Labels:** שם, אימייל, אודיו, תוכן משתמש, מזהה משתמש. הכל "מקושר למשתמש", לא למעקב, למטרת "פונקציונליות האפליקציה". זהה ל-PrivacyInfo.
- Privacy Policy URL: `https://הדומיין/privacy` · Support URL: `https://הדומיין/support`.
- Export compliance: האפליקציה משתמשת רק בהצפנה סטנדרטית (HTTPS), כבר מסומן ב-Info.plist.

## מה לא קיים עדיין
- התראות Push באפליקציה (ה-Web Push לא עובד ב-WKWebView). האפליקציה אומרת "יתווספו בעדכון הבא". הדרך: APNs + תוסף `@capacitor/push-notifications` + שרת.
- Google אינו מוצג באפליקציה (רק Apple ואימייל), בכוונה.
- ההקלטה הנקייה נבדקה בדפדפן. WKWebView תומך ב-MediaRecorder מ-iOS 14.5, והפרויקט מכוון ל-15.
