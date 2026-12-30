# Wedding Tales — agent handover

Read this before touching anything under `src/lib/salesAgent/` or
`src/lib/social/`. It is the state of a long build, written down so the
next session does not start from zero.

The commit messages in this repo are unusually long on purpose. They
explain *why* a thing is the way it is, including several decisions that
look wrong until you know what broke. `git log --oneline -15` then read
the ones that touch what you are about to change.

---

## 30.12: טלי on Instagram, Messenger and comments (branch `feat/meta-inbox-agent`, OFF)

The owner: «אני רוצה שיטפל במי שכותב במטא». `src/lib/metaInbox/` (playbook, fence, draft) and
`POST /api/meta-inbox/reply`. Same persona and rule as `taliModel.js`: facts only from `playbook.js`, a fence that
lets through only 190/500/690 and the album or sample link, no QR, no 22x22, no free, no promises, no person.
A supplier pitch is dropped before the model; a refund, an order or a complaint goes to the owner. Nothing is sent
unless `META_INBOX_SEND=true`. Make setup: `docs/meta-inbox-make.md`. Tests: `tests/metaInbox.test.js`.

## 30.12: one print order with several books (branch `feat/print-order-multi-items`, not merged)

The owner: one order to Top Print with all the books in it, one line per book, numbered by the supplier's mark
`Wd_<our order number>_<book>_<books>_<copies>` (e.g. `Wd_10006_02_04_01`). The same full mark is on the cover (text
and Code 128), inside the book (last page), in the file names (`Wd_10006_02_04_01_HC.pdf`) and in the line's job name
(`workName`). In the print window, set «ספר X מתוך N»: book 1 takes a new number, books 2..N take book 1's
(`continueOrderNumber`), so make them in order. The order screen gathers the newest set for each book of that number
and refuses to send until all N are made. A one-book order is book 1 of 1. Files kept before 30.12 keep the old names.

## 30.12: one simple system (branch `feat/simple-ui`, not merged)

The owner: customers found the screens not intuitive, and there were too many versions of everything.
- **One guest page.** `photo/BookWrite.jsx` is one screen (name, blessing with a live count, optional photo,
  send; 'how it looks in the book' on demand). `isBookVariant` is true for every event but poker, so the
  moment/romantic/night/dawn looks, studio presets and `numa/Guest` are no longer shown. The thank-you screen
  is ThanksGlass for all. Old code is still there, unreachable; delete it only on the owner's word.
- **One length.** `lib/blessingLimit` = 1500 everywhere (guest page, guest edit, /start, Numa, admin clamp,
  bot fact). The admin's per-event select is gone. 1500 with a photo was checked on the Jerusalem page.
- **One owner screen.** `/manage/[token]` home and blessings redrawn in the guest page's light look
  (`components/Simple/simple.module.css`): send/copy the guest link, blessings with in-place edit, search,
  an order mode. The cover is a small row, so the screen never opens on a default cover. Numa MyBook unused.
- **One way in.** `/login` shows only the e-mail link. After any sign-in, `afterSignIn` asks
  `/api/auth/my-book` and lands on the book's manage link; `/wedding/[id]/portal` sends owners there too
  (the super-admin keeps it). Google and the password: `/login?admin=1`.
- `/manage/sample` is a made-up book (lib/manageSample) on Vercel previews and `next dev` only.
- Book opening stays where it is: after the deposit (checkout branch `feat/deposit-190-690`, not this one).

## 30.12: the login e-mail carries the manage links (`/api/auth/enter-link`)

The «send me a link» e-mail lists the account's own books (`ownerId`, at most 5), each with its name, its newest
real blessings (no team blessing, no blank page) and its manage link, made with `manageLinkOrNone(id, 'login')`.
It goes to the account's own address only, like the welcome e-mail. No book, or no link in time, keeps the
one-hour sign-in link. Look and parts: `lib/emailBrand.js` (the welcome e-mail's frame).
30.12, the owner: a book starts with its blessings, never with a default cover before the owner designs one,
and he wants that everywhere in the product.

## 30.12: the welcome e-mail in the brand's look (branch `feat/email-tales-welcome`)

`welcomeEmail.js` redrawn in parchment, navy and gold: `email/header-tales.jpg` (the Tales logo on the Jerusalem
theme's watercolour), `olive.png`, `keepsake.jpg`, `logo-tales-light.png` on a navy footer. Same words, same links
(the manage version still links only `/manage/<token>` and WhatsApp). All e-mail logos now load `email/logo-tales.png`:
a new address, because mail clients cache a picture by address and `email/logo.png` kept showing the old wordmark.
Waits for the owner's yes before merging to main.

## 28.12: the opening asks name and date, and the cover goes before any price (live)

From `fix/tali-opening-dropoff`. The rest of that stack (`/numa`, `taliFree`, owner-contact moves) was merged
later on 28.12, with `TALI_PAY_AT_END` off.

- Opening (bar/bat): greeting, one product line, «איך קוראים לבן, ומתי בר המצווה?». No picture and no price.
- `detailsIn` (tali.js) reads name and date from one answer. The turn with the name carries `/api/og/name-cover`.
- A price is said only when asked (`taliOffer`: 792 until 31.1, then 990). «יקר» is answered; a discount stays the team's.
- The admin lead screen reads all leads. Digest, follow-ups and cron status still stop at 500: do not widen them
  without the owner's yes, it would message leads never messaged before.

---
## 27.12: the Numa screens (`/numa`, same flag)

With `TALI_PAY_AT_END=true`, `/numa` (landing) and `/numa/open` (opening a book, `server/numaOpen.js`) exist; both 404
otherwise. A book with `screens: 'numa'` (also the ones Tali opens) gets `components/numa/Guest` on its guest address and
`components/numa/MyBook` on its manage link (`?classic=1` shows the old screen). A book opened on the web has no owner and
no verified phone (`wedding_contacts.unverifiedPhone`): the bot does not know it. Nothing sends messages from these screens.
Look at them without a database: `node scripts/numa-dev.mjs` (made-up settings, real keys blanked), then
`http://localhost:3217/numa` and `/numa/preview/open|guest|book|blessings` (the preview is not in production builds).
Design source: Drive «WT landing Numa 27.12».
28.12, the owner: everything shown must look like the product. Covers are `BookCoverTemplate` and pages `BookPageTemplate`,
never drawings. The landing's pictures of pages and phone screens (`public/numa/real/`) are captures of
`/numa/preview/render|open|guest|book|blessings` (made-up child «נועם»); capture them again when those screens change.
`cover-photo.jpg` is the photo cover's art without the name. `screen-cover-choice.webp` is the live cover chooser.
The landing's page flip is `theme-1..6.webp`: the Jerusalem page theme (`lib/pageThemes.js`), paged by `expandBookPages`.
New `/numa` books still open in `autoBookDesign`; the theme is the owner's choice to make. Before making it the default:
the Numa screens draw one page per blessing (a themed page then shows the photo without the words), and `wearCover`
does not clear `coverTheme` (it would override the cover chosen at opening).
`public/numa/art/` was drawn with gpt-image-2 from the real renders; read its Hebrew letter by letter before replacing.

## 27.12: open free, pay at the end (`TALI_PAY_AT_END`, OFF, bar and bat mitzvah only)

With the flag `true` (and Tali on), a new bar/bat mitzvah lead goes to `salesAgent/taliFree.js`: name, the cover
with the name (`/api/og/name-cover`), date, then a free book on the lead's number (`server/openLeadBook.js`, one
per number, `tali_books`). Price only when asked, the owner's words; `price_locked` on the book; print from 10
blessings. No QR, stands, deposit or shop link in this flow. It asks the name again (the 27.12 «no name asked»
rule holds only with the flag off). 29.12, the owner: the price of this road is a flat 690 (`PAY_AT_END_PRICE`; it was 490 on 28.12), with no launch price or 31.1 date. A book already locked at 490 keeps 490.
Before switching on: the shop must charge the price locked on the book (today it charges its own price); the m1-m5
messages (`salesAgent/taliMilestones.js`) have no sender and no approved template.

## 24.12 — Tali answers new leads (`TALI_FLOW_ENABLED`)

With the Vercel variable `TALI_FLOW_ENABLED=true`, a new lead (and any lead with `lead.tali`) is answered by טלי,
the digital assistant (`salesAgent/tali.js`), before the birthday, opening-variant and model paths. Leads that were
already mid-chat stay where they were. To switch it off, remove the variable and redeploy.

- Price: 792 ₪ until the end of 31.1.2027 Israel time, then 990 ₪ (`taliOffer`). 792 is the shop's checkout link for
  product 6967 with the 20% code on it; the code itself has no expiry in the shop. `PRINT_PRICE` (690) is not hers.
- A message with no fixed words goes to the model with a closed fact list (`taliModel.js`). `fenceReply` drops any
  answer with a price, another link, a person's name as the speaker or a claim to have done something; then the
  team is told (WhatsApp ping and mail) and the chat stays open.
- The offer picture: an upload in `sales_media` under `tali_price_options`. It goes after the bar mitzvah opening
  and with the price message, to bar mitzvah leads only and only while the launch price holds (25.12, the owner:
  no photos of other books after the opening). Without it, text only.
- Whoever got that picture is never asked «רוצים שאשלח לכם את המחיר?» (26.12, the owner): after the date (or a name,
  from a lead already asked for it) she goes straight to the two ways. Leads who got no picture (bat mitzvah, other
  events) are still asked.
- The bar/bat mitzvah opening explains how it works and asks for the date, not the child's name (27.12, the owner);
  no name is asked in the chat. A date gets the two ways and the three week rule, also when the question was sent by
  hand (`ASKED_WHEN`) to a lead whose saved question is still the name. A month or a time is never saved as a name.

## 23.12 — an existing customer gets one link, `/manage/<token>`

The link needs no password and can edit and delete the book, so it goes only to the owner's own number or
e-mail, and any doubt means no link. `lib/server/ownerLink.js` is the only place that finds or makes it:
`ownerManageLink` (newest active one, made only when there is none) and `bookOfPhone` (exactly one real book on
exactly that number). Used by the bot's reply to a customer, the customer drafts, and the welcome and
balance-paid e-mails; without a link the e-mails carry their old links. Never put the token on the wedding
document (public read), in a log or in a model request: `hideManageLinks` strips it from chat history. Unchanged
on purpose: `PRINT_IN_BOOK_REPLY` and the /login line in `prompt.js` (a /start book carries no phone).
The event sign is also at `/manage/<token>/sign`; it shares `components/EventSign` and reads no Firestore.

Second round, same day: every message to the owner about their own book carries it (free start, reminder mails,
the `eve` follow-up, the admin's quick messages, the account mails). Anything that is sent either way uses
`manageLinkOrNone(id, by)`: '' after an error or four seconds, and then the old links AND the old words go out. It
MAKES a link, so call it only for a message that is really going to the owner; a preview or a loop over books uses
`existingManageLinks` with `ownersLink`. A book with a locale other than Hebrew never gets one. Messages the owner
passes on (`share_14`, `post_1`) keep the guest link. `transfer-owner` revokes the old links before the move.
The address must not reach outside services: `lib/privateAddress.js` keeps Clarity off `/manage`, `/arrange` and
`/admin`, and next.config sends `Referrer-Policy: strict-origin` there. From a page where Clarity runs, go to
`/manage` or `/admin` with a full page load (`openPath`), never `router.push` or `<Link>`.

After the review, same day:
- **Change of owner.** The phone on the book is still the old owner's. `transfer-owner` keeps it (it says this number
  is a customer) and sets `ownerPhoneUnconfirmed: true`; no link goes by phone until a phone is saved in the admin,
  which writes `false`. Whatever sends to the number on the book asks with `{ byPhone: true }`; a screen checks
  `ownerPhoneUnconfirmed(w)`, which also counts a book that changed owner before there was a mark.
- **Words decide the link.** `/manage` has no inside design, no event details and no approving. A message that speaks
  of these keeps the personal area: the `review` mail, `post_3`, and every admin mail without a `manageBody`.
- **Another language.** Such a book keeps the bot reply and the drafts of before, word for word (`foreign`).
- `hideManageLinks` also covers `/arrange/<token>`. Strip before joining or cutting a text, not after.

## Stopping the proactive lead messages (`admin_settings/leadReview`)

To stop everything instantly: **keep `mode: 'send'` and clear `sinceMs`** (null). Nothing goes out, and the old
nudge stays replaced. The release reads the document again before every single message, so a run that is already
going stops too (`stopped: 'switch'`); only a message that has already been claimed may still arrive.

- `mode: 'off'` or `'shadow'` also stops these messages, but it hands the job back to the **old nudge**, which
  starts writing to leads again if its own switch is on.
- Turning the bot off stops the messages as well, and the **live replies** to leads with them.
- To go again set `sinceMs` to a time in milliseconds, 22.12.2026 or later. An earlier one, seconds, or a string
  counts as none, and `templateTested` counts only when it is exactly `true` (`parseReviewSettings`).
- The morning digest (`/api/sales-agent/digest`) is not scheduled. What this feature adds to `vercel.json` is the
  `lead-review` cron alone, which plans and never sends. Scheduling the digest sends the owner a message a day,
  so it needs his yes.
- A lead who opened a free book and did not pay is still a lead: reviewed, released to and shown with a review on
  the book's row. `isOpenBook` (`leadReviewCore.js`) decides: only a book opened free (`createdVia` `self_serve`
  or `app`), and any sign of a customer closes it (a payment, an order, print, delivery, a demo, `lifecycleOff`,
  an event that has passed). One customer book makes the phone a customer's. The three readers share `splitBookPhones`; a new sign must also go into `OPEN_BOOK_FIELDS`.

## 23.12 — the opening names the two ways, and the open-book picture is gone

The owner picked the third of three wordings for the bar/bat mitzvah opening: before the event (collect ahead,
leaf through at the party) or after it, with the «ברכו את» stands. It replaces the 13.12 wording, and `howItGoes`
(14.12, below) is gone: a short answer to «מתי תרצו את הספר» is read by `chosenWay` in `mitzvah.js`, only when the
last message asked. The opening promises a sample cover and stand; no process makes sample covers yet.
`book_open_spread` is no longer a picture, on the owner's word. A saved opening variant naming it still loads.

## 14.12 — the reply to the child's name explains the book, and a small child is not a mitzvah

The owner, in his own words: after the child's name, two ways to collect blessings. 1: a link to share (blessings
and photos), a personal area to manage the blessings and pick the design, then the book is printed and arrives in
time for the event. 2: blessing at the event itself, at the «ברכו את» stands. Or both (`mitzvah.js`, `howItGoes`,
inside `nameReceived`; only that reply carries it). A small child gets way 1 only, with no promise about the event.
«In time for the event» is his wording: printing takes about 14 business days after the blessings close. A short answer to the name question with a non-mitzvah age moves the
lead to birthday (`mitzvahTrack.js`, `statesOtherAge`). It is read narrowly on purpose: moving a lead between
990 and 690 is not undone by the bot.

## 13.12 — the mitzvah opening, and the sample link travels with a picture

The owner picked a new opening for bar and bat mitzvah from three mock chats: it points at the picture above it
(«ספר כזה»), links the sample book and asks the child's name (`salesAgent/mitzvah.js`). Bar mitzvah leads get
`first-reply/bar_mitzvah_noam.jpg`, the book behind `/demo`; bat mitzvah and the standard track keep their pictures.
On this track any reply that carries the demo link goes out as that picture with the words as its caption, once per
lead (`first_card_*`); the opening itself always keeps its picture. Reminders and follow-ups are still text.

The owner the same day: the stands stay in the 990, and no reply brings them up unless the lead asks about them.

## 12.12 — bar and bat mitzvah leads are on a track of their own

The owner: 990 ₪ for bar **and bat** mitzvah, table stands included, hard cover and delivery; every
new lead who writes about one (not only the ad); an order goes to the owner. Birthday, wedding and
brit are unchanged (checked: 768 replies, nudges, follow-ups and prompts identical before and after).

- Membership is `lead.offer = 'mitzvah_990'`, set once by the route when a NEW lead's first message
  names bar/bat mitzvah (`salesAgent/mitzvahTrack.js`). Never from `eventType`: older bar mitzvah
  leads were told 690 and stay there. A lead who first writes «היי» got /start and stays free too.
- The first message counts together with the ad's headline (`body.referral.headline`, sent by Make),
  so an ad lead who deletes the prepared words is on the track before /start is ever sent. Their own
  words win: a birthday, wedding or brit named by the lead is not moved by the headline.
- Words and price: `salesAgent/mitzvah.js`. No free book, no /start, no deposit, no concession. No
  price unless asked. An order, a payment question or «איך מתחילים» hands over (no terms were set).
- First reply: one picture card, the owner's opening and under it the sign-sample offer. No opening
  experiment, no opening media. The model has its own offer block in the prompt and a draft that
  mentions 690, /start, a deposit or a paid stand is replaced (`NOT_THIS_TRACK`).
- 13.12: every sample offer on this track ends on the child's name, and a name alone (no photo)
  queues a sample (`nameForSample`, `requestNameSample`; needs the model's `celebrant_name`). In
  owner test mode the name is acknowledged and nothing is queued.
- `/start` itself still sells a bar mitzvah book at 690. The bot does not send the link to this
  track; the site was not changed.

## 10.12 evening — /start redesigned, and it asks for the first blessing

Two screens (the four sample books are the event buttons; then name, e-mail and the button above
where the keyboard opens), then the owner is asked for the book's first blessing (`StartBless.jsx`,
skippable, never inside the app's WebView), then the WhatsApp screen. The blessing is a normal
guest entry (`lib/firstBlessing.js` → `uploadQueuedEntry`). `StartScene` / `CoverMorph` are gone.
One real book was opened with it on the live database (mail off) and deleted: account, cover files
and both blessings saved. The seeded team page still comes before the owner's blessing.
**Live since 10.12 on Bar's yes.** Rollback = revert back to `f8e3903`. Not yet seen: a real phone
keyboard on this build, and a real sign-up from the ad.

## 10.12 — the ad button pressed again gets the information again

The bot used to answer "it is above". Now (`tapAgainMessage`): twice within an hour of their own
message, the two links; later, the opening again, as the picture card when they never got one
(so a returning lead can get a `first_card_*`, which the 8.12 note below did not allow). A lead
past a handover or about to pay gets the links only. No reply says "למעלה".

## 8.12 — /start is measured: Meta pixel and the ad a book came from

`lib/startMeasure.js`. PageView and CompleteRegistration, live host only, never in the
app. `utm_source` / `utm_campaign` / `utm_content` are saved on the event as `utm`.
This pixel has automatic advanced matching ON at Meta, which sends a hash of a typed
e-mail: keep `autoConfig false` before `init`, and `disablePushState` (later addresses
include private book links). A redesign of `StartWizard.jsx` must keep its two calls
(`tests/startMeasure.test.js` fails otherwise). `/privacy` describes it ("מדידת פרסום באתר"):
change what is sent and that wording has to change with it.

## 12.12 — no price unless asked, anywhere

The owner: never throw a number at a lead. Removed the unasked price from the repeat-tap message, the brit first
touch, `present_offer`, and the one reminder (`free_book`); `prompt.js` tells the model the same. A lead who asks
still gets the price, answered for that customer (`tests/salesNoUnaskedPrice.test.js`). Not done: a per-event
price (bar mitzvah 990 with stands) and the bar mitzvah segment flow, both waiting for the owner's answers.

## 11.12 — no price under the first picture

The owner: the caption of the first-reply picture (`cardWords`) no longer carries the 690 line, in every event
variant. A price asked first is still answered under the picture, and a repeat tap still gets it.

## 8.12 late — the first reply is a picture of the book with the words under it

The owner, on a screenshot of the live first reply: no picture, weak words. `firstReplyCard`
(decisionPolicy) turns the first reply that hands over the free book into one WhatsApp image:
`public/first-reply/{general,bar_mitzvah,bat_mitzvah,wedding,birthday}.jpg`, the reply as its
caption. `sendText` goes out empty, because Make's text module runs on any text; the words go in
`openingMedia1Caption`. It replaces the opening picture the live settings add to a first price or
"how" question. Brit, handoff and later turns are unchanged. If the image fails to send the lead
gets nothing, so keep the files on the app's own domain and never rename one without the code.
The pictures are drawn by `sales-kit/first-reply-8-12/make_cards.py` (outside the repo).

## 8.12 — the cover looks on /start (faces and a name, no props)

Five looks beside the classic: name behind the photo print, arch, full photo, gold, letters
(`lib/coverLooks.js` data, `lib/coverBake.js` canvas, `start/CoverPicker.jsx`,
`start/useCoverLook.js`). The art (colour, photo, frame) is baked once and saved as
`coverTexture`; the NAME STAYS LIVE TEXT, so it fits every length and prints sharp. Do not
bake the name in, and no CSS masks, gradient text or object-fit: print goes through
html2canvas. `coverFront` stands in front of the name and counts only while its `over`
is still the background. Photo looks are painted in the browser at 2000px and sent as
`coverArt`/`coverFront`; if that upload fails the book gets the classic with the photo.
`public/covers/looks` and `samples` (made-up people) were painted with coverBake itself.
The island stays valid for books that wear it but is no longer offered.
`namedCover.lookNamePlace` keeps ך ן ף ץ ק whole (behind a photo a hidden ן reads as ו);
the cover template and the link picture both use it.

### Choosing a cover on the design screen (8.12, owner: "without the words ספר הברכות")

No look writes anything but the name: the small "ספר הברכות" line is gone from `coverBake.js`
(a test refuses `fillText`). Six house paintings joined as looks (`public/covers/painted`:
Jerusalem, Kotel, bloom, sunset, balloons, olive), the old cover art with its lettering
removed plus one new Kotel painting; `paintingsFor` / `choicesFor` say who is offered what.
`components/CoverStudio/` is the chooser: "בחירת כריכה" in `/viewer` (any signed-in owner,
Hebrew only) and from the portal's book tab (`/viewer?cover=1`). It saves only on the button,
through `writeDesign`, as `wearCover(design, ...)`: saves MERGE, so every cover field is
spelled out, and `coverBack` puts the earlier one back. Photos are new files each time.
`/start` still opens on the classic cover, whose art does carry "ספר הברכות".

## 8.12 — the turn between covers

`start/CoverMorph.jsx` flows one cover into the next and waits for its pictures first
(`lib/namedCover.coverPictures`). The owner rejected a family of scenic layered covers
(trees, islands, pop-up book): "faces, and a name that sits well in the cover, no props".

## 8.12 — the picture under a shared link

Guest links and book links draw their own preview per event (`/api/og/<id>`,
`lib/shareCard.js`, what goes on it in `lib/shareCardPlan.js`). The cover is shown only
when it can be drawn as the owner has it (named covers, picture covers, default art);
otherwise the name alone. `/start` and every other page use `public/og/start.jpg` and
`default.jpg` (made once with `renderFanCard`, made-up names). Change the drawing and
bump `CARD_LOOK`, or chat apps keep the old picture.

## 8.12 evening — the bot does not stop at a person (funnel 1)

The owner wants a funnel nobody works in day to day. A voice note or a kind WhatsApp
does not pass on gets "write to me" and the bot stays (`recordInboundOnly`); a stranger
who opens with one gets the normal first reply. A picture, video or file still goes to a
person. What a paused lead writes is saved. Page and blessing limits are answered from
the shop's own words (`PAGES_FACT`, `answer_pages`) instead of handed off. Where the book
starts free (`startsFree`), the date, price-objection and hesitation replies no longer
talk about ordering first, set a date to decide by, or offer a phone call. The one
follow-up now brings people to the free book (`did_you_open` / `free_book`).
Still a person: refunds and cancellations, stands, a file of the lead's own to print,
a request for a call, and the "later" reply still asks when to come back to it.


## 10.12 — the glass look is on every house screen (branch feat/glass-everywhere, not pushed)

The owner: "do it all on the screens, high level, premium, simple, easy to operate and
see everything". The golden look (parchment, navy, gold frames) is gone from the owner
screens, the sign-in screens, the legal pages, `/my`, not-found, `/app`, `/demo` and the
whole super admin. Do not bring it back. This replaces the 27.11 section below.

- Glass is for the surroundings only: the sky and the wall (`public/start-assets/glass/`)
  at the head. Anything that has to be read (tables, forms, legal text) sits on a solid
  white card on the warm ground `#f4efe6`. Dark brown buttons, Heebo throughout.
- Where it lives: `components/Hall/hall.css` (tokens `--wt-*`, the dressed screens) and
  `app/admin/ui/` (`kit.module.css`, `shell.module.css`, `windows.module.css`, `theme.css`).
  Some names date from the older designs (`--purple` is the gold-brown accent,
  `jerusalemSerif` is Heebo, `.parchment` is the warm ground).
- Not changed on purpose: guest screens (the event owner's design, including the golden
  thank-you of that design), the previews in the design editors, and print output.

## 8.12 — the glass look, and every new event writes straight into the book

The owner liked the flowing glass style (evening sky, Jerusalem stone wall, the name in
giant letters, frosted controls) and asked for it on the blessing page, the book design
and the book viewing. This replaces the 27.11 golden look ON THESE SCREENS ONLY: `/start`,
the "book" guest page and its thank-you, the digital book, `/viewer`, `/portal` and the
cover studio, and since 10.12 everything behind the owner link (/manage, /arrange; the long
lists use components/GlassList). Do not "restore" the golden look there. The admin, `/my`, the classic
portal and the phone menu drawer were still golden then; they changed on 10.12 (below).

- Shared pieces: `components/GlassStage/` (backdrop, `useGlassStage`, `glass-chrome.css`
  for the header over a screen marked `data-glass-room`), `lib/glassGeometry.js`
  (`stageWord` is the giant name; do not use `lookNames` for it, it is Hebrew only).
- Only the surroundings changed. Page, cover and print renderers are untouched; no colour
  variable or font set here is read by them.
- The guest page changes only for `designVariant: 'book'` (or `?dv=book`). The digital
  book, viewer and portal change for every event.
- Owner's call 8.12 ("כן, תעלה"): every NEW event gets that guest page (`newEventVariant`:
  orders, `/start` and the app, admin-created; not poker). Existing events were not touched.
  A look picked in the studio clears the variant.
- The thank-you of the book page is its own screen (`thanks/ThanksGlass.jsx`, drawing only;
  upload and retries stay in `thanks/page.js`). "In the book" is said only after the SERVER
  has the entry (`getDocFromServer`; the phone's cache holds unsent writes).
- Owner's call 8.12: no seal or emblem and no photo of an open book on that page. Saved = the
  event's own cover swings shut over the guest's page (a tap opens it), nothing hung on it; the
  offer shows covers drawn by the app with made-up names (`thanks/CoverFan.jsx`).
- Its offer card (also on the classic thank-you): Hebrew guests go to `/start` ("free to open,
  690 only if printing"), with no event id in the address because the pixel there reports it;
  en/es/it go to the sales page and quote it (90 now, 600 on approval). `/start` is Hebrew only.
- The done screen of `/start` (`start/StartDone.jsx`) has one action: send the invite to
  WhatsApp, shown as it will be sent (`lib/startShare.js`). Everything else sits under "אחר כך".
- `BookWrite` hands the page's `onSubmit` the tap's event (`sendTap`). A first version
  called it with nothing and send did nothing; try a send on an offline server
  (fake Firebase project, never the real one) after changing that screen.


## 8.12 — every lead is offered the free book (not a sample cover)

The owner's call: whoever writes gets the free `/start` link, and the printed book is
what is sold. `startsFree` covers every event but a brit, which `/start` does not have.
Stands are no longer part of an order. They are a paid add-on (`STANDS`: 12 table
stands, 300), said only to whoever asks (`answer_stands`); wanting them goes to a person
(`handoff_stands`), and so does anything else about them, including a lead who was told
they are included, and a birthday. Only a whole-message "yes / add them" after the add-on
line counts as an order. `withoutStandsClaim` drops a model sentence that promises them. A free
book is quoted without a deposit: pay when it is ready. A shop order still charges
90 + 600, and the payment-link reply says so. The shop site and the terms page were not
changed, and the checkout has no stands add-on that this code knows of.
The first reply is wording the owner approved word for word; do not add to it. A shop
order always opens a NEW book (`api/createWedding`), so someone who has a free book and
wants it printed goes to a person (`handoff_own_print`), and "I want to order" after the
link warns them first. Upgrading a free book on payment is not built. The follow-ups,
the Make template and the live settings were not changed.

## 7.12 — the design studio is the super-admin's only (API and both rulesets)

Until now any signed-in person (anybody can open an account) could rewrite or delete
the shared designs, through `/api/studio` or straight from the browser. Both are shut:
the route answers 403, and `firestore.rules` / `storage.rules` pin the super-admin's
verified e-mail for `studio_*` and `studio/**`. The rulesets were released with the
Admin SDK. **Do not release rules from an older worktree: it reopens this.** Rulesets
before the change: firestore `d7a6ddac-69e2-4c69-a914-de796a5cf7fb`, storage
`2b139f89-18b4-45ee-b107-7fc90db2e1bc`. A second super-admin must be added to the two
rules files as well as to `SUPER_ADMIN_EMAILS`.

## 1.12 — birthdays: a gift written from home, no stands

Lord wants a second audience: someone organising a birthday gift. Everyone writes
from home through a link and the family gets a designed book, without stands.

- `/birthday` is a static sales page in `public/birthday/`, rewritten in
  `next.config.mjs`. It is a copy: edit `sales-kit/landing-birthday/` (outside this
  repo) and run its `publish-to-app.mjs`. Pixel and Clarity load only on
  weddingtales.co.il; it hands the shop the same `wt_draft` / `wt_src` cookies as the
  live sales page. noindex on purpose (the shop has its own birthday page).
- A paid birthday order opens with `designVariant: "book"` (`newEventVariant`), the
  straight-into-the-book guest page. Nobody has sent a blessing through that page
  from a real phone yet: try it before ads run.
- A new birthday book also starts on the silk design the page shows (`autoDesign`).
  The picker offers silk to weddings only (`studio_presets/studio_house_wd-silk`,
  `eventTypes`): add `birthday` there at upload (a data write, needs Lord's yes).
- The bot: `standsWith(eventType)` is false for a birthday only, in the fixed lines,
  the price repair and the prompt facts. The recorded event decides; a message counts
  only while there is none (`standsEvent`). This is every birthday lead and order, not
  only those from the new page. The opening line for a birthday still says guests
  scan a QR at the event, and the order mail still carries the printable sign.

---

## 1.12 — answer what was meant, then stop

Lord, on the bot's chats: it answers from the hip and says odd things (praise and
echo for every detail, "no pressure" to someone about to pay, tips nobody asked
for). The instructions asked for each: "write fast", "advance every turn", "a
reply is good if it invites another", "react to the detail and the date first",
and a tip chosen from the calendar and the stage. Those lines are gone; a tip now
comes only from what the customer wrote (or after payment), and the bot speaks of
itself as a woman, fixed lines included. `salesPlainReplies.test.js` holds this.
Also: "אעביר 190" / "אשלם מקדמה" is now a payment intent (a model that repeated
the pay question had it removed and could answer a payer with a bare "בטח."),
and the date answer opens with "רשמתי." instead of "מעולה, יש זמן."
Replaying that chat through the new code then showed the payer being told what
book we sell; a payer is now told where the deposit is paid (the link already in
the chat, or "לשלוח קישור לתשלום?").
Tests cannot show the replies read better: try the bot after an upload.

**Not covered:** the live settings text (`sales_agent_settings/active`
businessInstructions, rev 34) still says to advance a step every reply and to lead
to a payment link, and is injected after these sections. Changing it is a separate
write that needs Lord's yes. The old follow-up templates (ladder off) still say
"שולח קישור".

---

## 30.11 — a goodbye gets a plain goodbye

A lead said "מחר בבוקר נדבר", "מחר יעבור יבחר איתו ביחד", "תודה", and each got
praise, a push and a question. Lord wants "בסדר גמור, ערב טוב". `isSignOff`
(decisionPolicy) answers with one fixed line, greeting by the Israel hour, marks
the lead deferred, and calls no model; after a "later", a bare thanks gets that
line once and then silence. A question, money, a link, a price or a call in the
same message is answered as before. Also: "רוצים להזמין" (plural) was not read as
wanting to order. **Not done, and low value:** several messages in a few seconds
each get an answer, but on 30.11 only 4 of 88 arrived before the previous answer
was finished.

---

## 30.11 — every order includes ready stands

Lord: every order comes with ready stands carrying the sign, delivered home. In
the catalog (package and facts) and in the price, offer, payment-link and
price-repair lines. **How many and when are not known to us**, and the fact tells
the model not to guess. The QR sign by mail is still sent. The sales site, the
checkout page and the order mail do not mention the stands yet.

---

## 30.11 — Claude on the PC can send a lead pictures and words

Lord asked for the sender behind the bot to be usable from the chat with Claude,
with the conversation carrying on. `scripts/send.mjs` (`prepare`, `show`,
`approve`) writes a package to `sales_outbox` and knocks on
`POST /api/sales-agent/outbox {id}`; `salesAgent/outbox.js` sends it once, only
inside the 24h window, writes it into `turns` before sending, and closes a waiting
sample. The route has no key on purpose: it takes only an id, the package and its
approval live where only admin access reaches, and an approval lasts an hour.
**Run `approve` only after Lord's yes to exactly that package.** A package that
half left is never re-sent.

---

## 30.11 — one follow-up to a quiet new lead

Eight campaign leads in a day, six heard the price, none got the payment link and
nobody wrote to them again. Lord approved one automatic message.
`salesAgent/leadNudgeCore.js` (who and what) and `leadNudge.js` (send). It runs in
`GET /api/sales-agent/followups` (cron 07:30 and 15:30 UTC) only while the old
ladder is off; **`SALES_PROACTIVE_FOLLOWUPS_APPROVED` stays unset** (old leads
carry `followUpAt` and a template flag exists: enabling it could message
hundreds). Switch: `admin_settings/leadNudge` `{enabled, sinceMs}`, **off when
absent**; only leads first seen after `sinceMs`. Once per lead (`lead.nudge`,
claimed in a transaction before the send), 3 to 23 hours after their last message,
09:00 to 21:00, not Saturday, at most 10 a run. Never: a chat the owner touched
(`human`/`humanSince`), a customer, closed/handoff/later, a no, a question we have
not answered. Whoever heard the price gets the sales page (name the book, then
pay: the bot's own link, not the direct checkout), others the sample book. Direct Graph send; an account refusal gives the chance back and stops the
run. Status callbacks for it answer 202 (not registered in the delivery ledger).
The owner writes "תזכורת" to get both wordings the same way, with the switch
state. Every non-dry run stamps `sales_runtime/lead_nudge` (also off, quiet
hours, failed). A lead who writes between Friday morning and Saturday morning
falls outside every sendable run and gets none. **A manual reply that does not echo to the app is invisible here: send
"שקט <number>" when taking a chat over.**

**Fixed with it:** "אני רוצה להזמין" or "איך משלמים" was answered "שולח את
הקישור?", which no yes rule recognised, so "כן" got no link. The line now ends
"לשלוח קישור לתשלום?", and "תשלחו" / "כן אשמח" / "אשמח לקישור" count as a yes to
it (`tests/salesYesGetsLink.test.js`).

---

## 30.11 — blessing edits on the manage page are saved

`/wedding/<id>/admin` wrote text, name, framing, rotation, split, line breaks and
a replaced photo with `updateDoc`. The rules say `allow update: if false` on
entries (the released ruleset was read on 30.11 and equals the repo), so all of it
was refused, for the couple and the super-admin. Now one route,
`/api/entries/update` (owner or super-admin; the field list and limits are in
`lib/entryEdit.js`), and `lib/entrySave.js` on the page. A replaced photo is
written to `imageUrlOverride` like every other replacement, so the guest's photo
stays. A failed save shows a message and the editor keeps what was typed. Not
tried live: it needs a sign-in, and localhost writes production. Still open:
`portal/page.js`, the gallery and the guest pages read the raw `imageUrl`, so they
show the old photo after any replacement, and a photo changed in the portal stays
hidden under an earlier replacement.

---

## 30.11 — the owner's design changes on a customer's book are saved

The viewer wrote them from the browser, the rules let only the couple write the
event document, and the failure was silent (a cover uploaded for a customer sat in
storage and never reached the book). `lib/designSave.js`: a super-admin save goes
through `PATCH /api/admin/weddings` (`coverDesign`, `bookDesignPresetId` added;
design-only patches skip sale reconciliation), one at a time; the couple still
writes directly. Every cover upload gets a new file name, because storage rules
refuse writing over a file. A failed save shows a red notice in the viewer.

---

## 30.11 — a message the bot cannot read

Make passes `text.body` only, so a button tap or an unsupported type arrives
wordless and used to be filed as `document`: handoff, "a person will get back to
you", 48 hours muted. A new lead got exactly that. Now `inbound.js` keeps
`providerType`; `reaction`/`system` stay quiet; a new lead with any other unknown
wordless type gets the normal first message (the record says what arrived); an
ongoing chat still goes to a person, with the type in the reason. Real
image/video/audio/document are unchanged. Open: Make module 3 should also map
`button.text` and `interactive.*_reply.title` into `text`.

---

## 30.11 — the Picabook export comes out ready to enter

`admin/wedding/<id>/picabook-export`. Page counts are Picabook's steps of 4
(`lib/picabookLayout.js`): `expandBookPages` is untouched, decorative leaves are
added only after the last photo-and-text pair, no blessing moves, nothing is
trimmed. `cover_wrap.jpg` (`lib/picabookCover.js`, plain RGBA) is the whole hard
cover: editor canvas 919x454, faces x 38-450 and 470-882, y 20-435, front on the
left for a Hebrew book. The ZIP carries `manifest.json` (page kinds, no text).
Going down a step still means moving a blessing, by hand and with the owner's yes.

## 30.11 — the conversation the owner approved

After trying the bot he asked for: one message per reply, each question once
(event, date, payment link), the demo once, no promise to check and come back,
amounts with ₪. `tests/salesScriptedFlow.test.js` is that conversation.

- Written replies (`SCRIPTED_ACTIONS` in `decisionPolicy.js`): `first_touch`
  (a bare greeting, a request for details, the event or the price; any other
  question goes to the model), `quote_price`, `show_workflow` (event named),
  `offer_open` (the date answered). A plain yes to the payment-link question
  sends the page: one book is sold.
- One picture per chat, after the event is named. All the general pictures show a
  bar mitzvah book, so none goes out before.
- The opening plan adds the picture only; it has no closing message.
- A model answer thrown out by a guard is logged as `model answer replaced <rule>`.

## 30.11 — the owner can try the bot as a lead

From `SALES_AGENT_OWNER_PHONE`, "בדיקה" opens a test and "סיום" closes it
(`salesAgent/ownerTestCore.js`, state in `sales_runtime/owner_test`). While open,
his messages run as a new lead under `972500000999`; Make answers the phone that
wrote (`contacts[].wa_id`). Digest, mute and draft commands still work. The test
lead is deleted on open and close, closes by itself after two idle hours, and is
skipped by follow-ups, the handoff sweep and the digest. Model calls and picture
statistics do count.

## 30.11 — `/demo`, the one link the WhatsApp bot sends

The bot had been sending leads to a demo event that no longer exists.

- `DEMO.link` (`salesAgent/catalog.js`) is `/demo` (`app/demo`): a sample book
  to flip and the new blessing page (`?dv=book`), both on the event `ariel`
  (`dT0ZBrV4doQag3eHBNPL`, `isDemo: true`). Deleting that event breaks the bot.
- On an `isDemo` event the digital book shows only `demo-entry-*` blessings and
  the ones sent from this device (`lib/demoBook.js`), offers no design strip
  (a pick is saved for everyone) and links to the blessing page; the thank-you
  screen links back to the book. The filter is presentation, not access control.
- `/demo` left the redirect list in `next.config.mjs`.
- The ad button's text names the event, so a new lead's first answer is
  `show_workflow`; it now greets and explains before the link.
- Asking for an example, a video or the inside adds the link in code
  (`owesDemoLink`), so it does not depend on the model.
- Not promises of the shop, on the owner's word: silk-finish or premium paper,
  and a designer laying out every page. They are out of the catalogue, and
  `withoutUnbackedClaims` drops a model sentence that makes them.

## 13.12 — `/demo` rebuilt in the /start look, on a new sample event

- The sample event is now `4ETlgyKb9k20lohkrNo1` (`createdVia: demo`, `isDemo: true`),
  opened through /start with made-up people and blessings sent as guests. `DEMO` in
  `catalog.js` and `DEMO_LINK` in `scripts/lib/sign-compose.mjs` point at it. Keep the
  old `ariel` event too: links already sent to leads still open it.
- Every picture in `public/demo/noam/` and `upload-screen-book.jpg` is a real screen of
  that event. `tests/demoPage.test.js`: no price and no /start link on the page.

## 27.11 — a new blessing page: writing straight onto the book's page

Opt-in only: an event gets it with `designVariant: 'book'` (chosen in
`/admin/guest-design`), or one page load with `?dv=book`. No event has it
by default; who should get it is still Lord's call.

- Rules in `lib/bookWrite.js`; layout in `photo/BookWrite.jsx`, which only
  draws. Words, photo, camera, crop and sending stay in `photo/page.js`.
- The page shown is the real `BookPageTemplate` in the event's own design
  (`photo/BookSheet.jsx`, loaded after the controls).
- A gallery photo is cut when its drawer closes (`applyCrop`), so the page
  shows what the book will print.
- Fields are rendered and focused inside the tap (`flushSync`), or a phone
  does not open its keyboard. Check changes at about 390×420.
- The thank-you screen matches (`thanks-gold.module.css`); `?dv=book` is
  carried to it. Art: `public/guest-book/` (26 and 11 KB).
- Not tried: a real phone keyboard, an English event, a twins event.

## 27.11 — the golden look is on every screen, and live (fc16fde)

Lord chose the look of the admin's home (Jerusalem evening, parchment, navy
and gold, silver frames) for all screens. Do not bring back the "morning
light" look (branch `review/morning-light`) or the three worlds drawn after
it.

- Outside the admin: `src/components/Hall/` (`Hall.jsx` in the root layout,
  `hall.css`, `worlds.css`). `lib/hallRoutes.js` says which screens are
  dressed. Guest screens are not in it and keep the owner's design.
- One painting for every kind of event: Golden Jerusalem (Lord, 27.11). The
  per-kind paintings and `lib/eventWorld.js` were removed; do not add them
  back. The colours are the `--wt-*` variables at the top of `hall.css`.
- Art shared with the admin is in `public/admin-theme/`.
- Rollback: the version before this push is `e193588`.
- Still only in the working tree, not committed: the automatic cover and sign
  from one photo. `portal/page.js` and `LookStudio.jsx` there hold it on top
  of this look.
- Local pages answering 500 with `turbopack-next/internal/font/google` is
  Google Fonts failing in dev; delete `.next` and restart, or build and use
  the "(start)" preview.

## 26.11 — one home screen and four places in the super admin

- `/admin/customers` is the home: what waits for an approval (from
  `buildToday().waiting`), then the list of people. `/admin/today` redirects
  there; `api/admin/today` stays and feeds the home, the bot and the spend.
- The menu (`src/lib/adminShell.js`) is four places and two windows. A place
  with several screens shows them as tabs: events (events, QR codes),
  messages (leads, automations, mails), design (studio, guest page).
- The super admin lands on the home after signing in.

## 26.11 — screens removed because nobody used them

Bar asked to throw out what does not matter. Checked against production
counts and inbound links first; no data was deleted, git keeps the files.

- `/admin/project` (course presentation) with `api/admin/project-health`,
  `scripts/sync-project-code.mjs` and the `prebuild` step.
- `/admin/social-preview` with `api/social/preview`. `src/lib/social` stays,
  so the section about it below still holds, except that the test screen
  it tells you to open no longer exists.
- `/admin/album-studio` (no event had an album design). The album libraries
  stay.
- `/wedding/[id]/guests` (no event had a guest list, nothing linked to it)
  with the owner guest APIs. `api/guests/_auth.js`, the public guest route
  and `/g/` stay.
- `/register` is now a redirect to `/start`; the site footer is gone.

---

## 25.11 — one list of people (`/admin/customers`)

- Rules in `src/lib/people.js` (pure, tested), loaded by
  `src/lib/peopleData.js`: every `sales_leads` doc joined to books by the
  lead's `weddingId`, then by phone. One row per book, else per lead.
- Silent leads (14 days) and unsorted old events are "resting": a view rule,
  nothing is written for it. Do not bulk-close them.
- It writes nothing new: marks go through `/api/admin/customers`, lead
  actions through `/api/sales-agent/{leads,control}`.
- The old board with the message switches is `/admin/customers/board`.
- Next (spec stage 2): note, reminder, add phone, on private records only.
  `boardNote` on wedding docs is publicly readable, so do not add inputs
  that write it.

---

## 25.11 — the whole super admin has one frame, and spend counts more calls

- Every `/admin` screen is drawn inside `src/app/admin/layout.js` →
  `ui/Shell.jsx` (menu, bot and spend windows). Shared pieces:
  `ui/kit.jsx` + `ui/kit.module.css`; rules for which screen gets what:
  `src/lib/adminShell.js`. Print outputs get nothing around them.
- Model calls outside the reply route now book their cost through
  `src/lib/salesAgent/meter.js` (`meterAnswer`, `meterImage`): follow-ups,
  the Claude check, customer drafts, blessing help, cover images. A new
  model call should do the same. Totals jump from this date because of
  coverage, not usage. Cost per lead is no longer shown, since the total
  holds calls that have nothing to do with leads.
- Not counted: benchmark and history extraction tools, the Python blessing
  service when `BLESSING_ASSIST_URL` is set, failed calls, Make, Meta.

---

## 25.11 — the super admin now writes bot settings too (note for Codex / BusinessOS)

Lord asked to manage the bot from this app. The bot window on
`/admin/today` (`src/app/admin/today/BotWindow.jsx`, rules in
`src/lib/botSettings.js`) saves through the existing
`PUT /api/sales-agent/settings`. No route or contract changed.

- It changes only `enabled`, `mode`, `model` (+`provider`) and
  `businessInstructions`, sending the revision it read and the changed
  fields only. `changeNote` is `שונה ממסך היום`.
- BusinessOS and this screen now both write `sales_agent_settings/active`.
  The revision check refuses the stale writer (409 `STALE_REVISION`), so
  re-read before saving.
- Opening messages, prices, media and experiments stay BusinessOS-only;
  this screen shows the active openings read-only.
- Its model list is just Claude Opus 5.5 (answering leads) and Sonnet 5.5
  (priced, no lead answer on record yet). A running model experiment makes
  the model read-only here.

---

## ⚠️ 18.9 — Claude joined this repo. Read this section first.

Lord brought a second agent (Claude, via Cowork) into the sales system on
18.9 because sales were not happening. This section is written for the
next Codex session: what was found in the LIVE data, what was changed,
and what is deliberately left for you. Keep writing here, in this
format, when you change `salesAgent/`; Claude does the same.

### What the live table said on 18.9 (`/api/sales-agent/leads`)

208 leads since August, ~30 a week. 6 closed_won, 4 verified, 3,450 ₪.
**108 leads (52%) wrote exactly one message and never again.** 163 with
`followUpAt` in the past; only 31 ever received a follow-up. 23 in
`handoff`. Model spend for the week: 0.

Transcripts, not aggregates, found the cause:

- Shay Cohen (17.9) got opening A, then asked "האורחים סורקים באירוע או
  לפני?" and "האלבום מונפק אחרי האירוע?" — **no reply, ever.**
- A mother (15.9) wrote "אני צריכה לבר מצווה לבן שלי", "ספר מודפס" — got
  a generic "כל הפרטים באתר" from the opening's closing block. No price,
  no next step.
- Every "אבדוק תודה" after opening A got silence.

### Root cause — the scripted opening swallowed every later turn

`prepareOpeningRuntime` returns `eligible: true` for any lead with a
pinned `openingFlow`, on every message, forever. `runOpeningFlow` then
returns `parts: []` in two cases: the flow already reached `stop`
(`completed`, cursor past the end) and the flow is waiting for a photo /
event date while the customer typed words (`wait_photo` / `wait_event`).
`reply/route.js` turned an empty parts list into `noReply: true` and
returned. The sales agent below it — the decision policy, the model, the
price safety net, the media guard — was never reached for any enrolled
lead. Since ~31.8 every new lead is enrolled, so the whole agent was
effectively off. This is consistent with the 24.8 design ("no free-form
AI conversation… `stop` leaves the conversation to the owner"), but the
owner was not answering either, and nothing told him a question had
arrived. Lord approved reviving the agent after the opening on 18.9.

### What changed (commit 2f73574)

- `openingRuntime.js` — `prepareOpeningRuntime({ yieldWhenSilent })`.
  When true, a **text** turn that produces no parts and no approval
  request, while the flow is finished / `wait_photo` / `wait_event`,
  returns `eligible: false` with reason `opening-finished` or
  `opening-<action>-yielded`. Non-text turns (photo, owner approval) are
  never yielded — they advance the state machine and must be committed
  by the opening branch. Opening state is not touched, so a photo that
  arrives later still resumes the design/approval flow where it waited.
- `openingNoteFor(runtime, lead)` (same file, pure) — one Hebrew line for
  the prompt: what the opening already said (first text blocks, quoted),
  and whether it asked for a photo. Without it the agent greets a lead
  who was greeted an hour ago or asks for the photo again.
- `reply/route.js` — passes `yieldWhenSilent: settings.mode === 'full_sales'`
  and `openingNote` into `buildSystemPrompt`. Opening-only mode is
  unchanged.
- `prompt.js` — renders `lead.openingNote` under "what we know".
- `template-bootstrap/route.js` — accepts a super-admin ID token in
  addition to `x-wt-secret` (same door as `/leads`), so the template can
  be provisioned from the admin without pasting the secret anywhere.
- Tests: `salesOpeningRuntime.test.js` (5 new), `salesReplyRoute.test.js`
  mock now spreads the real module. Full suite: 1612 passing.

### Still broken, in order — Codex, this is the queue

1. **Follow-ups outside the 24h window are all blocked** —
   `blockedTemplateCount` — because `wt_followup` is not approved at
   Meta and `SALES_FOLLOWUP_TEMPLATE_ENABLED` is not set in Vercel
   (verified 18.9: the var does not exist; `WHATSAPP_WABA_ID` does not
   exist either, discovery through `WHATSAPP_BUSINESS_ID` must work).
   163 leads are waiting on this one switch. Provision the template, get
   it approved, then Lord sets the flag. A `{{1}}` MARKETING body is
   the kind Meta rejects as too generic — have a concrete fallback text
   ready.
2. **Nothing writes `sales_health_runtime/followups.lastRunAtMs`.**
   `readSalesHealthRuntime` reads it, the health card shows `lastRunAt:
   null` forever, and there is no way to tell from the admin whether the
   cron ran. Write it at the end of every non-dry run.
3. **`?dry=1` on `/followups` never returned** in two attempts (>5 min,
   `maxDuration: 60`). Dry mode composes a model call per due lead with
   no route deadline; with 163 due that is a hung request. Give dry a
   cap (say 10 items) and a deadline.
4. **Opening A hands hot leads to Lord** ("מכין דוגמה ואחזור") and 23 are
   sitting in `handoff` with no SLA and no reminder. Either the approval
   queue gets a daily nudge to Lord, or variant A stops promising a
   personal sample. Product decision — ask him, do not guess.
5. **Opening B (99% of traffic) is `media > media > stop`** — two files
   and no question, no price, no "מתי האירוע?". Now that the agent
   answers, a closing question would turn one-message leads into
   conversations. Lord's own rule: whoever asks a price gets a price.
6. The Anthropic breaker state is stale (15 consecutive failures, last on
   ~20.8, `lastSuccessAtMs: null`) and `fallbackModel: claude-haiku-4-5`
   is probably retired — the blessing assistant in this repo runs on
   `claude-sonnet-4-6`. Not urgent while the arms are OpenAI/Gemini, but
   the health card shows amber for a reason nobody is acting on.

### How Claude works in this repo (so the two of us do not collide)

Same rules as yours: pure logic in `src/lib`, tests in `tests/`, no
secrets typed anywhere. Claude commits from Lord's machine with the
OneDrive workarounds (`.git/_locks/`, `--no-verify`), runs the suite in
a clean clone, and pushes by clicking Sync in VS Code. Commit messages
carry `Co-Authored-By: Claude`. If you find a change you did not make
under `salesAgent/`, `git log` will say which of us and why.

### 19.9 handoff to Claude — duplicate WhatsApp price bubble

Codex is changing only the BusinessOS opening-template editor (line and
paragraph controls, transport-order preview, and duplicate-copy warnings).
Codex is deliberately not editing `salesAgent/` while Claude owns it.

The user's screenshot shows the intended opening text, price image and CTA
text, followed immediately by another standalone 690/990 price question.
That last bubble is not part of the intended opening sequence: the opening
branch returns before the normal price-response guard. The leading causes to
prove are either one Meta inbound processed under two transport `eventId`s,
or a stale legacy Make text/iterator route emitting after the canonical route.

Claude: inspect the matching Make execution and persisted inbound claims using
sanitized IDs only; establish whether two event IDs map to one Meta message ID;
make the canonical Meta message ID the idempotency authority where appropriate;
add a regression proving one inbound creates at most one opening/price reply;
and verify the live blueprint has one answer route plus one closing route and no
legacy text iterator. Do not change active copy, prices, media, variants, leads,
or production settings in this investigation. Hand back exact files, commit SHA,
test evidence, and remaining live-verification risk before deployment.

Parity note: BusinessOS now permits shared text variables only on plain `text`
blocks. `normalizeBlock` accepts variables on `ask_event`/`ask_photo`, but
`runOpeningFlow` currently reads `block.text` directly for those two branches
instead of resolving the pinned variable version. The UI restriction prevents a
blank customer question today. If Claude adds tested runtime resolution for ask
blocks, hand that contract back to Codex before the selector is re-enabled.

### 19–20.9 — what Claude changed after reading the live transcripts

Lord's instruction on 19.9: drop the phantom package, write like a person,
listen to the other side, think like a salesperson; on 20.9: make the
agent much more attentive, value-giving, and closing. Commits 115c55e,
06b4d3e, cfef6e9, c78ae47 and the one carrying this note. Codex: the
duplicate-bubble investigation above is still open; none of this touches
transport, Make, or the opening editor.

What the 19.9 transcripts showed (24h, ~20 conversations): the model was
timing out at the 10s OpenAI cap and the canned "הספר מרכז…" line went
out instead; the price enforcer re-quoted 690/990 to a customer who
merely *mentioned* price ("חשבתי שהצעת מחיר מיוחד"); the bot quoted a
1,490 "פרימיום מלכותי" that the shop does not sell; it contradicted a
private offer Lord had made to a customer in the same chat; and it
answered personal details ("בר מצווה של האחיין", a date) with product
paragraphs.

- `agent.js` — `DEFAULT_TIMEOUT_MS` 16s per attempt (`attemptCapMs`);
  the auto-chain still uses 10s. `sanitizeReply` strips cliché openers
  ("מעולה!", "בהחלט,") and collapses `!!`.
- `catalog.js` — premium package removed. Two packages only: digital
  690 (6258), printed 990 (6271, recommended). Tests assert no 1,490.
- `decisionPolicy.js` — `pricesRecentlyStated(lead)`: a bare price
  *topic* word is intent `price` only when the last two assistant turns
  did not already carry the catalog prices. Last-resort fallback line is
  human ("רגע, אני בודק ומיד חוזר…"). **New:** `warmPaymentOpener` —
  for `send_payment_link` the model's first bubble goes out before the
  deterministic price+link line if it is ≤140 chars with no digits, no
  URL, no question, no phone-call language; otherwise the link line
  alone, exactly as before.
- `prompt.js` — the `turnDecision` is no longer pasted as JSON. It is
  rendered as the **last** section, `## התור הזה, בקצרה` (`turnBriefing`):
  the customer's last line quoted, intent and move in Hebrew, the facts
  that are known and must not be re-asked, what may still be asked
  (only for `answer_then_qualify`), length/question budget, and a three
  question self-check. `buildSystemPrompt` takes `incomingText` for this;
  the reply route passes it. A `human`/`humanSince` lead gets the rule
  never to deny an offer the owner made. Sales-flow block shortened;
  media prose shortened.
- `examples.js` (new) — `workedExamples()`: eight customer lines with a
  good reply (catalog prices interpolated) and the bad reply seen live,
  plus a "what reads as a machine" list. Injected before the style note.
- `journey.js` — `VALUE_TIPS` +3 (`panel_fixes`, `older_guests`,
  `far_date`). **`pickValueTip({stage, eventDate, todayISO, text})`**
  returns at most one tip: text triggers first (סבתא → older_guests,
  שגיאות → panel_fixes, …), then the calendar (past → after_event,
  ≤21d → timing, ≥75d → far_date), then stage. `journeyBlock(stage,
  {tip})` renders only that tip; the full list is no longer in the
  prompt. `engaged`/`demo_sent` briefs rewritten to react first, send
  the demo rather than ask, and offer the printed link once event and
  prices are known.
- `conversation.js` — "### להקשיב לפני שעונים"; price and "אני אחשוב"
  moved out (they live in `selling.js`).
- `followupStrategy.js` / `whatsapp.js` — approved Meta template
  `wt_followup_he` (one `{{1}}` = name) is the default outside 24h;
  `SALES_FOLLOWUP_TEMPLATE_NAME` overrides. `leads.js
  recordFollowUpRun` writes `sales_runtime/followups`; the cron writes it
  after every run; `?dry=1` capped at 10 leads.

Rendered prompt for a typical engaged lead: ~16.2k chars / 349 lines
(was 15.7k before examples and briefing, with the JSON block gone).

Open, for whoever gets there first: 13 August-era leads got the approved
template at 20.9 07:49 UTC, Meta accepted 6, none delivered after 4h
(`staleAccepted`). Check template delivery callbacks. Consider first
name only in the `{{1}}` parameter (profile names arrive as "דורית זוזות").

### 22.9 — read from WhatsApp Web, 24 hours of real chats

Lord: "שורה תחתונה הבוט לא מוכר". What the transcripts showed, and the fix
for each (all in `decisionPolicy.js` unless noted; tests in
`salesDecisionPolicy.test.js` under "what the 21-22.9 transcripts taught"):

- Two customers received the literal text `[image: book_open_spread]` and
  no picture. `liftInlineImageMarkers` strips the marker from the words and
  promotes the key to `image`; applied in the reply route and again in
  `enforceSalesReply`.
- A payment link went out as `checkout/.add-to-cart=6271`: `keepOneQuestion`
  replaced the `?` inside the URL. URLs are now masked before the limit.
- "כמה יעלה לי 2 ספרים" twice, price list twice: `hasOnlyCurrentCatalogPrices`
  accepted only 690/990. `allowedPrices()` adds add-ons and package + n×add-on.
- A second click on the ad ("אפשר לקבל מידע נוסף") re-sent the opening in
  new words. Intent `ad_cta_repeat` → deterministic `send_demo` (the demo
  link once; afterwards "שלחתי למעלה את כל הפרטים"). `isAdCta` also matches
  the Arabic/English/Russian button texts.
- "יש לי קובץ, רק להדפיס" was quoted 990: intent `print_only` →
  `handoff_print`, deterministic line + `handoff=true`.
- "רוצה שאשלח לך דוגמה?" → `resolveOfferToSend` drops the question and
  attaches the next unseen picture, or appends the demo link.
- The same picture twice inside one minute: `leads.js` now writes
  `mediaRequested` at completion; the route dedupes against it.
- A document got silence for hours: the media branch in `reply/route.js`
  sends one `MEDIA_ACK` line before the handoff.
- "בר מצווה בפברואר" left the opening waiting for dd.mm.yyyy
  (`openingExperiment.qualification`): the event type alone now qualifies;
  `eventTypeOf` also knows יום הולדת and Latin spellings.
- Morning follow-ups were "תוכל לראות באתר" ×25 → one reply. `followupStrategy`
  first touch is `demo_first` (demo link, `cta: 'demo'`), `one_question` for
  demo_sent/offer_sent, `real_page` for later touches; the follow-up prompt
  forbids the website link and gendered verbs when the gender is unknown.
- `agent.js` sanitizer also drops "כיף לשמוע", "מצוין", "יופי", "בטח" openers.

Still open and NOT code: Lord answered three chats by hand (21.9 20:59,
21:54; 22.9 11:10) and the bot did not pause — on 22.9 it closed a lead
"מעליו" one minute after he wrote. The reply route handles Meta's
`smb_message_echoes` (see `outgoing`), so either Make does not forward the
echo field or the WABA is not subscribed to it. Verify in Make/Meta before
touching the route. Also open: why 21.9 20:31 ("בר מצווה בפברואר") produced
no reply at all — check the lead's `modelExecution` once the admin session
is available.

### 29.9 — "הרבה לידים ולא קרה כלום": three failures, none of them the prompt

Numbers for 21-28.9 from `/api/sales-agent/leads`: 86 new leads, 52 wrote
one message and nothing more, 0 sales, and the follow-up queue had sent
5 + 17 messages on 21-22.9 and then ONE in the six days after. Causes:

- **Follow-ups died on 22.9, by my hand.** `followupStrategy` gained
  `one_line`, `one_question`, `real_page`; `prepareFollowUpDelivery` in
  `leads.js` still whitelisted the four old ids and threw
  `INVALID_FOLLOWUP_METADATA` — inside `processLead`'s `catch {}` that only
  logged "lead failed". Every run since composed 25 and delivered the one
  lead whose plan happened to be `graceful_close`. The whitelist is now
  `FOLLOWUP_STRATEGY_IDS` / `FOLLOWUP_CTAS` exported from
  `followupStrategy.js` and imported by `leads.js`; a test walks every plan
  `planFollowUp` can produce against it; the catch logs the error code and
  the run stamp carries `lastRunFailedCount`. Lesson: a whitelist copied
  into another file is a second source of truth with a delay fuse.
- **Variant B silenced itself.** Seven B leads went `human: true` with
  "הלקוח שלח document" in the same minute the opening's pricing sheet went
  out — Meta echoing our own document, Make not marking it as an echo, the
  media branch handing the lead to a human forever (the customer's next
  text is never answered). `completeSuccessfulExchange` now stamps
  `lastOutboundMediaAt` when a media part goes out; `isOwnMediaEcho`
  (leadsCore) treats a non-text inbound within 3 minutes of it, with no
  customer text in between, as our echo → `skipped: 'own-media-echo'`,
  no handoff. Zero D leads had this, because D sends video+image, never a
  document.
- **gpt-4.1-mini writes Arabic letters inside Hebrew words**: seven of ten
  follow-up drafts ended "לאיזה אירוע זה אצلكם?". `hasMixedScript`
  (decisionPolicy) → deterministic reply in `enforceSalesReply`, and the
  strategy's own `templateText` in the follow-up route.

What the same numbers said about the opening: "דמו לפני מחיר"
(`v_d3b0f1e2a9c4`, video → page → ask event) got a second message from
18/28 leads; B from 14/55. Published rev 31: D at 100 %, B off.

Not code, for Lord: two `ready_to_pay` leads (21.9, 24.9) and eight
handed-off leads waited for a human all week. The "44 שיחות מחכות לך"
alert in the follow-up response is real, not noise.

### 29.9, later — the funnel became a mechanism

Lord: "הוא לא תוקף… זה לא הגיוני שלא היו מכירות שבועיים… יש לך יד
חופשית… צריך לבנות מנגנון." The same 34 conversations read again for
one thing: how many times did the bot ask for the order? Zero. It
explained, asked "מה מעניין אותך יותר", asked about the style of the
event. So the moves that sell are now written by `decisionPolicy.js`,
not phrased by the model:

- `event_answer` → `present_offer`: one sentence that puts the book at
  THEIR event (`EVENT_LINE`), both prices, the close ("רוצה שאפתח לכם
  את הספר? שולח קישור."), and the cover image from their kind of event
  (`pickEventImage`). Stage → `offer_sent`. Also fires on a statement
  ("הבנתי") once the event is known and no prices went out.
- `price` (plain "כמה עולה") → `quote_price`: catalog prices + the close
  when the event is known, else the event question. Quantity/upgrade
  questions ("2 ספרים", "שדרוג") keep the model, validated as before.
- `affirmative` ("כן", "סבבה", "יאללה") after a close line or after the
  prices → `send_payment_link` (link + "אחרי התשלום… פוסטר לאישור תוך
  48 שעות"). Before any prices it is a wish to hear more.
- `positive_signal` after prices → the link; before → the offer.
- `objection`: price → open spread + the digital-now/printed-later door;
  second price objection → the ONE concession with its date
  (`concessionLine`, `CONCESSION.validDays` from today); third → the
  price, plainly, and the close. "אחשוב"/"להתייעץ" → the concession
  with a date and "מתי נוח שאחזור?". "רחוק" → the reason to open early.
  `concessionOffered(lead)` reads the transcript ("במתנה") so it is
  never given twice.
- `hotLeadPing` in `reply/route.js`: the owner is told, without muting
  the bot, when a lead reaches `ready_to_pay` or hears the concession.
- Follow-up #2 for `offer_sent/objection/demo_sent/commit_later` is
  `deadline_offer`: the same concession sentence, scripted, no model.
- The prompt's "מהלך המכירה" is the five steps; MOVE_HE tells the model
  when the system writes the line and it only fills the fact fields.
- Live: experiment rev 31, "דמו לפני מחיר" at 100 %, B off, intro says
  poster / a page per blessing / the parents approve.

Prices unchanged (690/990). Lord allowed lowering them; the read is that
nobody was asked to buy, so price was never tested. If a week of the
mechanism produces asks but no payments, the next lever is a WooCommerce
coupon on the printed book, not the list price.

### 1.10 — no picture ever left the building

First 12 leads under the mechanism, read in full. One of them (יום הולדת,
30.9) said "תשלח לי" to the link, then asked six times for an example to
show the family and got words each time: "איפה זה??", "זה לא שולח כלום".
Her `mediaRequested` had five keys; `imagesSent`/`mediaSent` were empty
on every lead in 14 days. In Make's history a reply turn with
`hasImage: true` ran only the text module: the scenario's routes are
"שליחת טקסט פעם אחת", "פתיחה מבוקרת · N · תמונה/סרטון/אודיו" ×3 and
"סיום ומעבר לשיחה". **There is no `hasImage` route** since the 24.8
blueprint patch (BusinessOS `make-blueprint-patcher`), and the model-reply
payload never filled the `openingMedia{n}` slot fields. 31 pictures on 18
leads were dropped at the router while the text promised them.

Fix in `reply/route.js`: a reply-time image or video fills slot 1
(`slotFields`, shared with the opening branch), with the same outbound id
`completeSuccessfulExchange` gives the image part, so the delivery
callback matches the ledger row. `openingMediaCount` counts it. Test:
"routes a mid-conversation picture through Make slot 1".

Also from those 12: "לא תודה" / "לא מה שאני מחפשת" are a no; a
handwritten guest book is `not_our_product` (one honest line, close);
"תודה לך" after a close gets silence, not "רגע, אני בודק"; a bare "כמה"
is a price question; the own-media echo guard is 90 s and same kind
(`lastOutboundMediaKind`), because a voice note after our picture was a
person.

Still not code: all follow-ups go out next morning through Meta's only
approved template ("רק מוודא שלא פספסתי"); the checkout asks nine fields
incl. a required postal code and an optional phone; the ad greeting still
says "ספר לנו כיצד אפשר לעזור".

### 1.10, afternoon — the approach, not just the bot

Lord: "הדרך שאני ניגש ללידים לא מספיק טובה?" Four answers, three of them
code:

- **Timing.** The ladder (1, 3, 7 days) spends every touch in the week a
  parent is least ready. `preEventTouchDate` schedules one more touch
  30 (or 14) days before a known event; `MAX_TOUCHES = MAX_ATTEMPTS + 1`;
  `isFinalAttempt` takes the event date so touch 3 says "נדבר לקראת
  האירוע" (`until_event`) instead of goodbye, and touch 4 is `pre_event`
  (poster deadline + concession + a customer's words + the close),
  scripted.
- **The phone.** `call_request` → `offer_call`: "בטח. בר יתקשר אלייך
  היום. באיזו שעה נוח?", handoff=true, owner ping. The two hesitation
  lines (second price objection, "אחשוב") end with "ואם נוח יותר בטלפון,
  בר יחזור אלייך לדקה." The prompt no longer forbids calls; the model
  still never offers one itself (CALL_LANGUAGE guard stays).
- **Trust.** `PROOF` in catalog.js: four lines from the landing pages,
  quoted via `proofLine(i)` on the first price objection, the first
  silent touch (`one_line`) and the pre-event touch.
- **Intent at the source** is the ad, not code: price and the book in the
  creative, "לאיזה אירוע?" as the greeting. Lord's.

Same afternoon, outside the repo: WooCommerce checkout now requires the
phone (so a purchase can close its lead) and not the postcode; sells to
Israel only (no 250-country select); product 6271 renamed to what the
bot says. Template `wt_followup` ({{1}} body) submitted to Meta;
`SALES_FOLLOWUP_TEMPLATE_NAME` is set once it is approved.
`SALES_AGENT_OWNER_NAME=בר` is set in Vercel.

### 1.10, evening — the arrange-the-blessings link

Lord: a super-admin should be able to mint a link, send it to the book
owner, and the owner arranges the blessings "בלי שם משתמש וסיסמא". The
owner's admin page already has the screen; the wall in front of it was
the problem.

- `/arrange/[token]` (`src/app/arrange/[token]/page.js`): one list, drag
  handle, ↑ ↓ and "לראש", "לפי זמן", autosave 900ms after every change
  with a pinned status bar. No Firestore in the browser — everything via
  `/api/arrange/[token]` (GET entries in book order, POST `{order}`).
- The token is NOT on the wedding doc (`digitalTokens`/`statsTokens` are,
  and `/weddings/{id}` is world-readable). It is the id of a document in
  `arrange_links`, closed in `firestore.rules`; 32 random bytes base64url.
  Revoked / unknown / malformed all answer 404. Helpers and the WhatsApp
  text in `src/lib/arrangeLinks.js`.
- `/api/admin/arrange-links` POST/GET/DELETE (super-admin); the POST
  returns the link AND a ready message. `ArrangeLinkPanel` in `/admin`'s
  detail drawer: create, copy, open, "שלח בוואטסאפ ל<first name>"
  (wa.me with the owner's phone), list, revoke.
- `writeEntryOrder` (`src/lib/server/entryOrder.js`) is the one writer of
  `orderIndex`: reconciles the request against the live entries (deleted
  ids drop, blessings that arrived meanwhile go to the end), batches of
  450. **The owner's admin page now saves through it too**
  (`/api/entries/order`, owner-or-super-admin). Its old client-side
  `writeBatch` was exactly the case the note above flagged: rules say
  `allow update: if false` on entries, nothing caught the rejection. Also
  fixed there: `getEntries` hands back `timestamp` as a millisecond
  number, so `ts?.seconds` was never truthy — upload times never showed
  and "סדר לפי זמן" sorted nothing; and the page's own re-sort put
  unindexed entries first while the book puts them last.

### 1.10, night — twenty-one ghosts in every run

`wt_followup` was approved; `SALES_FOLLOWUP_TEMPLATE_NAME=wt_followup` is
set in Vercel. The 16:20 run then sent **4** follow-ups out of 25 Graph
calls (17s, 200, no errors). The other 21 were leads from August with
`lastDeliveryStatus: 'requested'` and a fresh `deliveryRequestUntilMs` —
re-requested, sent, and never recorded. Twice a day since August.

The loop: an attempt Meta accepts but never delivers (phone off, no
WhatsApp, blocked) leaves `deliveryPendingAttemptId` on the lead when its
30-minute lease expires. `prepareFollowUpDelivery` cleared the outbound
id and the lease on re-request but **not the attempt id**, and
`recordDeliveryEvent`'s `ownsLogicalAttempt` compared that stale id with
the new attempt's, saw a stranger, and dropped the new attempt's own
`accepted` AND `failed`. The lead sat on `requested`, looked due again at
the next run, and was sent the same text again — taking 21 of 25 places
while ~200 live leads waited (`health.followups` red, "queue-overloaded").

Three changes: (1) re-request clears the attempt id; (2)
`recordDeliveryEvent` has `ownsRequest` — the lead's current
`deliveryRequestOutboundId` IS this event, whatever older pending fields
say; (3) `findStaleDeliveries` + `settleStaleDeliveries`, run first in
the sweep: an expired attempt (`stale` / `stale-requested`) counts as the
touch it was — `followUpCount + 1`, `followUpAt` from the ladder,
`lastDeliveryStatus: 'stale'`, in-flight fields cleared,
`staleSettledCount`. Unreachable numbers now walk the ladder like anyone
and stop after `MAX_TOUCHES`; a late `delivered` cannot double-advance
(`logicalAlreadyAdvanced`). The route reports `settledStale`.

Dry run (`?dry=1`) composes correctly with the universal template:
`one_line` with a customer quote, `deadline_offer` with the dated gift.

### 4.10 — a blank page, on purpose

Lord: in the viewer, as super-admin, insert an empty page — no blessing,
no photo, only the book's background. Until now the only way was a
blessing with nothing in it, and the notebook/collage layouts draw their
empty card and sparkles on those.

- `kind: 'blank'` entries (`src/lib/entryKinds.js`: `isBlankPage`,
  `blankPageDoc`, `insertAfter`, `withoutBlankPages`). Same subcollection,
  same `orderIndex`, so every reader places it. `kind`, not `type` — the
  legacy /api/entries route wrote `type`.
- `BookPageTemplate` paints only the surface + frame overlay for it, after
  the per-page style merge (a blank page can still get its own
  background from the page picker). `expandBookPages` never pairs it in
  duo mode and restarts pairing after it.
- `POST /api/entries/blank` `{weddingId, afterEntryId|null}` (super-admin):
  Admin SDK `add` + `writeEntryOrder` on the live entries in one request.
  Removal is `/api/entries/delete`.
- Viewer pills per page: "+ עמוד ריק אחרי", and on a blank page "עמוד
  ריק" / "הסר עמוד ריק"; "+ עמוד ריק בסוף הספר" under the page picker for
  the empty-book case. After each action the entries are re-read
  (`reloadEntries`) — `pages` is in flip order, and the server owns the
  order it just wrote.
- Counters that say "N ברכות" to a person (portal, owner admin, Picabook
  header) exclude blanks; the owner admin list and the arrange link label
  them "עמוד ריק" so they can be ordered like anything else.

### 11.10 — a photo as the whole page

Lord: on a blank page (or any page), add a picture that fills the whole
background. No new rendering path — it is the page's own `backgroundUrl`,
which every surface already paints `cover` edge to edge (blank leaf,
classic, duo, composed) and which the html2canvas exporters already
rasterise the same way they do uploaded studio backgrounds.

- Page editor row "תמונה על כל העמוד": upload (browser → Storage
  `weddings/{id}/pagebg_{entryId}_{ts}.jpg`, compressed to ≤4MB/3000px),
  replace, remove, and "מה לשמור בחיתוך": למעלה / מרכז / למטה. Saved
  through the normal debounced page-style write; the route's own-storage
  check covers the URL.
- New per-page key `backgroundPosition` ('top'|'center'|'bottom', in the
  canonical defaults as 'center'); `surfacePosition(style)` in
  pageStyle.js maps it to CSS and every surface reads it through there.
  The sanitizer drops any other value — nothing free-form reaches CSS.
- On a blank page the row comes first and the name/blessing/photo rows
  are hidden (they move nothing there). On a blessing page it sits above
  the page colour. Not offered on polaroid/scrapbook/notebook/collage/
  window: those paint their own texture and ignore `backgroundUrl`.
- The upload remembers which page it started on; if the operator moved
  to another page meanwhile it refuses instead of pinning the photo to
  the wrong page.

### 17.11 — /site2, second pass: the table at the entrance

Lord: better selling ideas, a page that looks special and designed, not
default; use media, build elements and windows; content and conversion
too.

- The page is now laid out as a sales letter: hook → what is lost
  without the book → the mechanism, tried by hand → make it yours → how
  it runs → real books → why not a paper guest book → proof → the offer
  and its price, reframed → the promise → questions → close.
- Hero: a composed scene of the real parts — a real QR poster
  (`sign-elia`), the guest page on a phone, two real pages, and the book
  as a hardcover with real thickness (`.b3`, CSS 3D: front, page block,
  top, back). It leans toward the pointer on desktops. Numbered tags say
  the mechanism in three words. Under it, a strip of the seven real
  covers passes by.
- The headline is about people, and takes the name once it is typed:
  "כל מי שאוהב אותו. בספר אחד." → "כל מי שאוהב את נועם. בספר אחד."
  (per event: אותו / אותה / אתכם / "כל המשפחה והחברים").
- New pieces, each a single number or a plain mapping, no timers that
  can fight each other:
  - `#lost`: envelope against page, a drag-to-compare (`--x`, a range
    input underneath so it works by keyboard). The envelope is drawn in
    CSS; the page is a real page.
  - `#demo`: type a blessing on a phone and see it set on a book page.
    A sample types itself once when the block comes into view and stops
    the moment the visitor writes. Labelled as a sample page; what is
    typed stays in the browser.
  - `#how`: four stations with real media — a real poster, the guest
    page, a real page with the approve controls, the printed book — and
    the 40-second film in its own block.
  - `#books`: each cover opens a window (`<dialog>`) with the book in
    3D and "make one like it", which sets the event type and goes to
    the builder. Jerry's also shows real pages.
  - Pricing: what is in the 990 as an itemised list, a per-guest
    division (990 ÷ guests, plain arithmetic), and the promise as its
    own dark block.
- The page style chosen anywhere (demo or builder) is one value and
  applies to both the sample page and the cover.
- Still true: no timers, pop-ups, counters or invented reviews; the
  sample blessing is in a guest's voice and marked as a sample, never
  attributed to a customer.
- Checked in a real browser, phone and desktop: the builder end to end
  (`tools/flow.mjs`), the new pieces (`tools/widgets.mjs`: slider by
  drag value and by keyboard, typewriter then own text, 320 characters
  still inside the page, shared style, per-guest numbers, the window
  opening, Escape returning focus, "make one like it"), axe WCAG 2 AA
  clean, no sideways scroll from 320px. First load on a phone is about
  0.95MB (the hero now carries four real images).
- Not done: Codex media (still waiting for Lord's device login; two
  codes expired), carrying the brief into the order, the WordPress
  plugin for this version.

### 16.11 — sales page v2 at /site2: build the book, then order it

Lord gave mebook.ai as the reference and asked for a full sales page for
the blessings book, "with purchase and creation of the book", with every
honest conversion device, and media made together with Codex.

- Preview: `https://app.weddingtales.co.il/site2` (static files in
  `public/site2`, rewrite in `next.config.mjs`, `noindex`). The first
  homepage at `/site` is untouched. Nothing is installed on
  weddingtales.co.il.
- What was taken from the reference is how the page sells, not how it
  looks: the offer and the price sit in the hero, the visitor sees their
  own product before paying, every chapter ends with the same button,
  objections are answered by a comparison table, "nothing is printed
  before you approve" is repeated, and soft tinted grounds split a long
  page into chapters.
- The builder (`#make`): event type → name(s), optional date, optional
  photo → cover style → package → order. It is a SIMULATION and says so
  under the cover; the real cover is made by the designer after the
  order (catalog.js). The photo is read with `URL.createObjectURL` and
  never leaves the device. The cover backgrounds are the app's own page
  textures (`public/textures/tex4..8`).
- The name the visitor types is echoed on the page: the hero headline,
  the order button, the bar on phones, the last call to action.
- The accent colour follows the event type (`html[data-ev]`), and the
  hero book shows real covers of that event type.
- The date gives a true sentence, not a countdown: days until the event
  and the 48-hours fact; "write to us first" under three days; "you can
  start after the event" for a past date.
- Prices: printed 990 ₪ with 1,190 ₪ struck through — checked against
  the shop's Store API on 16.11 (regular 1190, sale 990, on sale).
  Digital 690 ₪ has no higher regular price in the shop, so no
  strike-through there. The 300 ₪ upgrade price stays off the page.
- Left out on purpose: countdown timers, "limited time", pop-ups, email
  capture, counters of customers, invented reviews. The reference uses
  several; none would be true here. Proof on the page is the same real
  material as `/site`: seven real covers, real pages, two photos of
  printed books, two WhatsApp messages word for word, the TV clip.
- The order buttons go to the same add-to-cart links as before (6271,
  6258). The builder's choices are saved in this browser
  (`localStorage` `wt_book`) and in a cookie `wt_draft` on
  `.weddingtales.co.il` (no photo, no personal details beyond the names
  typed). NOTHING READS THAT COOKIE YET: the shop and the app do not
  receive the brief. The page does not claim they do.
- Source: the session's `site2/` folder (`src/build.py`, `site.css`,
  `site.js`, `tools/`), copied to `sales-kit/site-2026-11-v2/` in Lord's
  folder. Build: `python3 src/build.py` → `dist/next/site2/`.
- Checked in a real browser: the whole builder on a phone and a desktop
  (`tools/flow.mjs`), no sideways scroll from 320px up, axe WCAG 2 AA
  clean on both, first load about 0.7MB on a phone.
- Not done: Codex media (Codex CLI is installed in the session and waits
  for Lord's device login), carrying the brief into the order, the
  WordPress plugin for v2, the four event pages in this design.

### 14.11 — the manage link gets a photos-only page

Lord: in the manage-the-blessings link, also a link to see only the
photos, without the blessings, and choose which stay.

- `/manage/[token]/photos` (same token, same API). A contact sheet of
  every photo in the book, shown whole (contain, never cropped, turned by
  `photoRotation` like the book), a full-screen viewer (swipe, arrows,
  the phone's back button closes it), and two lists: "בספר" and "הוצאו
  מהספר". Reached from "רק התמונות" on `/manage/[token]`. The site header
  is hidden on this page (Header.jsx), like on `/arrange/`.
- Two new actions on `/api/manage/[token]`: `removePhoto`, `returnPhoto`.
  The server decides what "out" means (`planPhotoRemoval` in
  `src/lib/manageLinks.js`):
  - a blessing WITH words keeps its page. `imageUrl`, `imgAspect`,
    `imageUrlOverride`, `imgAspectOverride` move into `removedPhoto` on
    the same entry and are set to null;
  - a page that is ONLY a photo (album pages, a guest who sent just a
    picture) goes to `entries_trash` whole, same as `delete`.
  `returnPhoto` undoes either. It refuses (409 `entry-has-photo`) when a
  different photo was added to the blessing in the meantime.
- Why the fields move instead of a `photoHidden` flag: the portal, the
  public gallery and the mobile app read `imageUrl` raw, and five doors
  write a new photo to it. A flag would need every reader to honour it
  and every writer to clear it. With `imageUrl: null` the entry simply is
  a blessing without a photo on every surface, print included.
- `GET /api/manage/[token]?photos=1` adds `removedPages` (photo-only
  pages in the trash), so the "taken out" list survives a reload. The
  main manage page does not ask for it.
- Nothing is deleted from Storage, here or anywhere on this path.
- Checked: tests/managePhotos.test.js runs the real route against an
  in-memory Firestore (14 tests); the page was driven in a real browser
  (phone and desktop) against a mocked API. NOT run against the real
  Firestore from here — there are no Firebase credentials in this
  environment.
- Not done: the owner's logged-in ניהול ברכות (`/wedding/[id]/admin`) has
  no photos-only view, and the main manage page does not say "a photo
  was taken out" on a blessing whose photo is waiting in `removedPhoto`.

### 11.11 (night) — "החלף תמונה" spins forever on the same computer

Lord: "I press replace photo, it loads for a long time and nothing
happens." Same computer on which guest photos fail from Firebase Storage
with ERR_CERT_AUTHORITY_INVALID (entry below).

- The management screens upload straight from the browser to Storage.
  When the browser cannot reach that host the SDK does not fail — it
  retries quietly for up to ten minutes. Hence a spinner and nothing.
  (Likely cause; the failing upload request itself was not captured.)
- `src/lib/uploadEventImage.js`: the direct upload is now watched. If it
  errors, or no byte moves for 12 seconds, it is cancelled and the same
  file is posted to our own domain. Once that happened, later uploads on
  the page go straight through us.
- `POST /api/upload/event-image` (rules in `src/lib/eventImageRules.js`):
  signed-in user, a real decodable jpeg/png/webp up to 4MB, an event
  that exists, a new file name under `weddings/{id}/` — never an
  overwrite. Stricter than storage.rules, which lets anyone create there.
- Using it: replace photo and album upload in ניהול ברכות, replace photo
  and page background in the viewer's per-page controls.
- Not using it yet: cover upload (it overwrites `cover.ext`, which this
  route refuses), the studio pages, and the guests' own upload flow.
- Not tested end to end: the route needs the service account, which this
  session does not have. Only its refusals were exercised after deploy.

### 11.11 (evening) — the book shows its pictures on a network that blocks storage

After ניהול ברכות moved to our own domain Lord saw its photos on his
computer, but in the book viewer the cover showed and the guest photos
did not. So on that computer the guest photos (JPEG) fail straight from
`firebasestorage.googleapis.com` while the cover (PNG) loads from the
same host. Why is not known — a filter or antivirus on that machine that
treats photos differently is the likely kind of cause; nothing on our
side differs between the two files except type and name.

- `src/lib/storageReach.js`: a shared answer per page load. EVERY
  storage picture a template is about to show is checked once (it shares
  the browser's own request, so it costs nothing when it loads). If any
  picture fails from storage and the same picture loads through
  `/api/img`, the page is "blocked". Checking only one sample would have
  picked the cover on his machine and concluded all was well.
- `BookPageTemplate` and `BookCoverTemplate` read that answer and, when
  blocked, pass every storage address in the entry and the style through
  `viaOurDomain` (→ `/api/img`, 1920px, quality 88). Those two templates
  are what every surface renders through, so the viewer, the digital
  book, the design galleries and the exports are covered from one place.
- When storage is reachable nothing changes: same objects, same original
  files, no request to `/api/img`. Checked three ways on event 6128:
  photos failing and cover loading, the whole host failing, and normal.
- `/api/img` now draws SVG artwork (studio backgrounds) to a picture
  instead of redirecting to the original.
- `viaOurDomain` is for rendering only. Never save what it returns.
- Still loading straight from storage: `<img>` thumbnails outside the
  two templates (background pickers in DesignControls, the studio pages).

### 11.11 (later) — "אל תחתוך תמונות" now starts at the upload

Lord: a photo a guest uploads should go into the book whole, and the
page should take that into account, also against the blessing.

- What existed: the per-event switch `weddings/{id}.noPhotoCrop` already
  makes every book surface show photos whole, in a slot shaped like the
  photo and capped by what else is on the page (photoSlot.js, the
  `maxSlotH` rules in each layout), with the body font shrinking as the
  blessing grows (`pageFitFactor`).
- What was missing: the guest page ignored the switch. A gallery upload
  always went through the 4:3 cropper, so a "whole photos" book only ever
  received 4:3 photos.
- Change (`src/lib/fullPhoto.js`, wedding/[id]/photo): when the switch is
  on, the gallery upload shows the whole picture instead of the cropper
  and uploads all of it, scaled so the long edge is at most 2400px
  (enough for the 21cm printed page at 300dpi). Switch off: exactly as
  before, same cropper, same pixels.
- Not changed: the in-page camera still saves the 4:3 frame the guest saw
  in the viewfinder. The mobile app is a separate repo and was not
  touched.
- Not decided: the switch is still off by default for new events.
- Found on the way: `salesAgent/catalog.js` DEMO.writeBlessing points at
  event `0oeixSvNuY9uKEmZ0GVg`, which has no document in Firestore.

### 11.11 (afternoon) — ניהול ברכות shows its photos through our own domain

Lord still saw no photos on /wedding/6128/admin from the computer he was
on (regular and InPrivate windows), with one
`net::ERR_CERT_AUTHORITY_INVALID` in the console; on his phone they
showed.

- The event is fine: 39 entries, all 39 photos answer 200 from Firebase
  Storage, and the page renders them in a clean browser.
- So something on that computer or its network refuses the secure
  connection to `firebasestorage.googleapis.com` (a web filter or an
  antivirus that inspects HTTPS). Not confirmed — the failing address was
  never captured. The home PC this session is linked to was not the
  computer he was using, so the browser checks made there say nothing
  about it.
- Change: the page asks for every photo as `thumbUrl(url, width)` from
  `src/lib/imgProxy.js`, i.e. `/api/img` on our own domain, with
  `onError={fallBackToOriginal}`. The browser no longer talks to Google's
  storage host on this page, and a page of 12 photos is ~0.3MB instead of
  ~5MB. Checked with that host blocked in the browser: all 12 still show.
- Only this page was changed. The viewer, the digital book and the print
  exports still load originals (the exports need the full files).

### 11.11 (noon) — pictures not loading: /_next/image answers 404

Lord: "why aren't the pictures loading?"

- Found: `https://app.weddingtales.co.il/_next/image?...` answers 404
  (`x-matched-path: /404`), for any source, with or without parameters.
  The portal builds every cover and every guest-photo thumbnail from that
  address (`opt()` in wedding/[id]/portal), and the mobile app does the
  same (wedding-tales-mobile src/lib/img.ts). So those pictures were
  broken, while pages that load photos directly (viewer, digital book,
  guest pages, landing) were fine.
- Not caused by the build wrapper from the night before: the preview
  built with plain `next build` (#18) and the production deployments of
  3.11 and 4.11 answer 404 at that address too. The optimizer came in on
  26.8; `vercel.json` moved to `services` (Next + the Flask assist
  service in one project) on 14.9. Most likely the built-in optimizer has
  not been wired up since then. Not proven — deployments older than 3.11
  were not tested.
- Fix: our own resizer. `src/app/api/img/route.js` (sharp: EXIF rotate,
  resize, webp/jpeg/png) with the rules in `src/lib/imgProxy.js` (same
  two source hosts as before, widths snapped to a short list, an hour in
  the browser and a day on the CDN, private for /api/book-photo sources).
  If resizing fails, it redirects to the original picture instead of
  showing a broken one.
- `next.config.mjs` rewrites `/_next/image` → `/api/img` (beforeFiles),
  so the installed mobile app works again without an update. The portal
  now asks `/api/img` directly.
- Do not use `next/image` or `/_next/image` in this project while
  `vercel.json` has `services`. Use `/api/img?url=…&w=…&q=72`.

### 11.11 (morning) — the super-admin could not log in

Lord: "it looks like I have no user on barbenbh@gmail.com".

- The account exists: /api/auth/password-link only sends its email when
  `getUserByEmail` finds the user, and that email reached his inbox the
  same morning.
- Cause: the 3.11 login change (#16). `afterSignIn` looks for an event
  owned by the account and, finding none, returns `{ path: null }`; the
  login page then shows "לא מצאנו ספר ברכות שמשויך ל-…" and signs out.
  The super-admin owns no event, so he was thrown out on every login,
  and after choosing a new password on /set-password too. Before #16 the
  login fell through to a portal that did not exist, and he went on to
  /admin from there.
- Fix: `superAdminHomeFor(email)` in lib/superAdmin.js. `afterSignIn`
  asks it first and sends a super-admin to /admin, with or without an
  event. Customers are unaffected.
- No password was set for him. He logs in with his own password, or
  picks a new one with "אין לי סיסמה / שכחתי" on /login.

### 11.11 (later still) — /lp no longer sells a package that does not exist

`public/lp.html` (the page the sales bot sends leads to) still showed a
third package, "פרימיום מלכותי" at ₪1,490, whose button went to
`add-to-cart=5480`, a product the shop does not have. It was removed from
`salesAgent/catalog.js` on 19.9 at Lord's instruction but stayed on the
page, and three weekly marketing reports flagged it.

- Removed the card, its schema.org Offer, its CONFIG.buy link and the
  price from the meta description. The grid is two columns now.
- Left alone, for Lord to decide: the "נותרו 4 משבצות" chip, the stats
  (240+ / 18,500+ / 4.9), the struck-through prices and the testimonials
  on that page. None of them could be checked against real data.

### 11.11 (later) — builds dying in next/font, `npm run build` now retries

Merging the /site preview, two builds out of three failed on files the
change never touched (landing/LandingClient.jsx, wedding/[id]/guests):

    An error occurred in `next/font`.
    TypeError: Cannot read properties of null (reading '1')

- Cause: next/font/google downloads the font CSS from Google on every
  build. That night Google answered, some of the time, with font URLs like
  `fonts.gstatic.com/l/font?kit=…` (no `.woff2`), and Next 15.5.9's loader
  (`google/loader.js`, the `/\.(woff|woff2|eot|ttf|otf)$/` match) crashes
  on them. Reproduced with curl and Next's own User-Agent: roughly one
  answer in ten for Noto Serif Hebrew; the app asks for ~14 families.
- Production was never down: a failed build leaves the last good
  deployment serving.
- Fix: `npm run build` is now `node scripts/next-build.mjs`. It runs
  `next build` and, only when the output says the failure was next/font
  talking to Google (`scripts/lib/font-flake.mjs`), waits 15s and builds
  again, up to 5 times. Any other failure exits at once, as before.
- Not done, worth doing: move the fonts into the repo with
  `next/font/local`, so a build never needs Google. That changes how every
  page loads its type, so it should be looked at on real pages first.

### 11.11 — new weddingtales.co.il homepage, preview at /site

Lord asked for the marketing site rebuilt to convert, with real examples
and a non-default look. The live WordPress homepage (plugin
`wedding-tales-atelier-v4`, page 6749) had no prices, no purchase button
and a demo form that sends nothing.

- Built as static files so one source serves two targets: `public/site/`
  here (preview at app.weddingtales.co.il/site, `noindex`, rewrite in
  next.config.mjs) and a WordPress plugin zip (`wt-site`) that renders the
  same page on the main domain. Source + build script live outside this
  repo, in the owner's `sales-kit/site-2026-11/` folder.
- Direction: paper, ink, one ballpoint blue. Blue is only (a) things you
  can press, (b) real blessings set in handwriting (Gveret Levin). Heebo.
- Every image is real and already published by the owner: Jerry's 90th
  book (the public digital edition, captured page by page), the covers,
  the bar-mitzvah page and open spread, the QR signs (codes blurred —
  they are live event codes), the guest phone screen, the "ארבע חתונות"
  clip, the 40s film. No testimonials, no invented numbers.
- Hero is a flip book of Jerry's real pages (CSS 3D, no library), with
  the blessing on the open spread quoted underneath.
- Buttons go straight to checkout: 6271 (990 ₪) and 6258 (690 ₪).
- public/ pages skip the React layout, so Clarity is inlined by hand.
- Second pass, 11.11 ("make it better"): says what it is above the
  headline ("ספר ברכות מהאירוע", inside the h1), a second quiet action in
  the hero that opens Jerry's whole book, a four-point timeline under the
  steps (today / 48 hours / at the event and after / 14 business days),
  the digital plan lists what the catalog really includes (unlimited, PDF,
  a full year), a line under the plans that nothing is printed before
  approval, an FAQ answer for guests who missed the event, a film poster
  that shows phone and paper together, a WhatsApp row in the phone menu,
  and the covers shelf is reachable by keyboard. Every claim is from
  `src/lib/salesAgent/catalog.js`. The 300 ₪ upgrade price stays out of
  the page on purpose: the catalog keeps it for price objections.
- Third pass, 11.11: Lord said the flip book "goes crazy". It did. Cause:
  each flip armed a timer that, when it fired, compared the book's state
  to the target *that flip* was given and called go() again if they
  differed. Two flips started close together (a second click, or a click
  the other way) each kept "correcting" the other, so the pages turned
  back and forth forever. z-order was also reset by those stale timers
  while a page was still in the air.
  **The rule now:** the book has one number, p (0 closed, 1 first spread,
  …). Every pixel is drawn from p in one function, draw(). Clicks, drags,
  keys and the auto-open only move p. There are no per-page timers, no CSS
  transitions on the leaves and no preserve-3d / backface-visibility (the
  back of a leaf is a mirrored face that is switched on at 90°, when the
  leaf is edge-on). Do not add a transition to .leaf or .book.
- GSAP 3.13 + ScrollTrigger are self-hosted in `public/site/assets/js/`
  (free "no charge" licence). GSAP only tweens p and the entrance/scroll
  states. Without it (blocked, or reduced motion) site.js falls back to
  rAF for the book and shows everything else at rest.
- "Before" states for motion exist only while `<html>` has `.wt-anim`.
  The head script adds it when motion is welcome and removes it after 3s
  if site.js never took over, so a failed script can not leave the page
  blank. Anything animated in gets `.is-in` and its inline styles cleared.
  `tools/motion.mjs` (in the sales-kit folder) checks all of this frame by
  frame: entrance, drag, touch swipe, 12 clicks in a second, vertical
  scroll that starts on the book, timeline, FAQ, reduced motion, no GSAP,
  no scripts at all.
- 11.11, later: Lord sent real material. A new part before the prices,
  "כשהספר מגיע הביתה": two photos of printed books (Elia, Meital & Bar)
  and two WhatsApp messages from customers, typed out **word for word**
  from his screenshots, with no names added (the screenshots had none).
  Never tidy their wording and never attach a name or a book to a message
  that did not carry one. Step 3 now shows the sharp bar-mitzvah page he
  sent (`page-hanoch`), which is the same page that appears printed in the
  open-book photo further down.
- 11.11, evening: Lord asked for more character and three removals.
  Removed: the "לאיזה אירוע" list that led to the old event pages (those
  links stay only in the footer), the event links in the phone menu, the
  photograph above the footer, and the dark boards around the flip book.
  Hero is now a pile of five real covers that take turns (`[data-deck]`).
  It follows the same rule as the flip book: one number (which book is in
  front), every book placed from it in draw(). It advances by itself until
  the visitor touches it, then stops.
  The flip book moved into "לכל אחד עמוד משלו" on the ink background, and
  loads its inner pages only when it is about a screen away.
  Character: two ballpoint underlines (hero, closing), a slow band of event
  names under the hero, a little paper grain, and a real handwritten
  blessing before the last line. Pen blue is still only for things you
  press, real handwriting, and those pen marks.
- 12.11: Lord still found it "default", was shown eight rendered directions
  (print, colour field, night, scrapbook, magazine, retro, pastel, candy)
  and rejected all of them. What he then said is the brief: **premium,
  clearly a blessings book, not gaudy, not childish, but special; "like
  Apple in the experience"; use the real examples well.** So: product-first
  and calm. White and one soft grey (#F5F5F7), near-black text, weight 700
  instead of 900, 28px tiles, the books carry all the colour. The band,
  the pen underlines and the paper grain are gone. Do not bring back
  stickers, starbursts, hard shadows, gradients on text or loud colour.
  Hero is centred: name, one line, one sentence, two actions, then the
  pile of real covers, large.
  On screens ≥980px the flip book is pinned and **the scroll turns the
  pages** (ScrollTrigger pin + scrub writes the same single number p; the
  arrows scroll to the matching place). Below that width it is tapped and
  dragged as before.
  New "מה מקבלים" grid: six facts, all from the sales catalog.
- 12.11, event pages: the four SEO pages (bar mitzvah, bat mitzvah,
  wedding guide, birthday) now exist in the same design. Preview:
  /site/bar-mitzvah, /site/bat-mitzvah, /site/wedding, /site/birthday.
  **Their words were not rewritten.** `tools/events_extract.py` reads the
  live pages into `src/events/<key>.json`; `src/events.py` lays that copy
  out again between the shared parts of the homepage (how it works, facts,
  real messages, prices, closing). One h1 per page (the live pages had
  two), FAQPage structured data where there are questions.
  In the plugin they are served at the **existing addresses**, behind a
  second checkbox, and keep the title, description and canonical the SEO
  plugin already gives them. Left out on purpose: the invented sample
  blessing and the AI illustrations of the old birthday page, and the old
  price blocks (the shared price section replaces them).
  Bug found on the way: a floor shadow under the hero pile was 3px wider
  than a phone, which let the page slide sideways by a pixel. The hero now
  clips horizontally.

### 4.11 — setting the cover from a phone

Lord: on the phone there was no way to put a cover on the book.

- Cause: the cover editor (DesignControls, cover mode) lives only in the
  desktop rail of /wedding/[id]/viewer, which is `hidden lg:flex`. The
  phone only had the interior preset strip.
- Now, phone + super-admin: a "עיצוב הספר / כריכה" switch
  (MobileModeSwitch) under the header. Cover → the preset strip hides, the
  cover shrinks to fit, and the same DesignControls in cover mode docks
  under it (MOBILE_COVER_PANEL_VH = 46, `hideModeTabs`). Title, subtitle,
  text position, photo upload (the phone's picker/camera), position, zoom,
  background — all saved through the same handleStyleChange → coverDesign.
- Same audience as desktop: the cover tabs were already super-admin only.
- Fixed on the way: PositionPad's touchmove listener was an inline arrow
  that was never removed, so on a phone the cover photo kept following
  every later touch on the page. Named handler + touchcancel now.
- The cover HTMLFlipBook is keyed on its size (react-pageflip reads size
  only at mount) so it re-fits when the editor opens.
- Checked at 390×844 with touch, mocked admin + event: switch, editor,
  typing a title updates the cover live.

### 3.11 (later) — customers pick their own password, or use Google

Lord: an easy way for people who already have a book to log in — choose
their own password, or sign in with Gmail.

- /login: "אין לי סיסמה / שכחתי" → email → POST /api/auth/password-link.
  The route answers the same whether the address exists (no account
  enumeration), throttles to one email per address per minute
  (`auth_link_requests/{sha256}`, closed by the catch-all deny), and mails
  OUR link: `generatePasswordResetLink` → oobCode → `/set-password?code=`.
- /set-password: verifies the code, two password fields (min 6, Firebase's
  floor), confirmPasswordReset, signs in with it, goes to the book.
  Expired/used code → "get a new link" → /login?mode=reset.
- /admin "שלח איפוס סיסמה" now sends that same link (`sentByUs` copy)
  instead of overwriting the password with a random one.
- "המשך עם Google": signInWithPopup. Shown only when GET
  /api/auth/providers says Google is enabled AND the host is an authorized
  domain (Identity Toolkit admin API with the service account; null when
  it can't tell → shown, errors handled). Needs Lord to enable Google in
  the Firebase console — code can't do that. Same-email accounts: Firebase
  links Google into the existing password account for gmail.com (same uid,
  so ownerId still matches); other domains get
  account-exists-with-different-credential → Hebrew "use your password".
- Shared `afterSignIn()` (cookie, remember-me, routing). An account that
  owns no event now gets "we found no book for X" and is signed out,
  instead of landing on /wedding/<uid>/portal (an event that isn't there).
- Login errors are Hebrew (`authErrorMessage`) instead of raw Firebase text.
- Rendered in Chromium with mocked auth: login, reset request, set-password
  validation, invalid link. Real Firebase not exercised here.

### 3.11 — moving an event to another email (super-admin)

Lord: "change the email the event belongs to, even if I opened it in
someone else's name".

- The trap: who can open an event is `ownerId` (Auth uid) — /login, /my
  and firestore.rules all check it. The edit form's "אימייל הלקוח" field
  only rewrote `ownerEmail`, the label, so the table showed the new
  address while the event stayed in the old account.
- Now: /admin → event → "בעלים של האירוע" (OwnerTransferPanel) →
  POST /api/admin/transfer-owner. Finds the Auth user for the email or
  creates one (random password, like create-user), writes ownerId +
  ownerEmail + ownerChangedAt, appends the old owner to `previousOwners`,
  and optionally emails the new owner (password for a new account, "added
  to your account" otherwise). Old account untouched, just loses the event.
- "Already this owner" is judged by uid, not email, so events whose label
  was hand-edited the old way can still be moved properly.
- The edit form shows the email read-only and no longer PATCHes it — a
  stale draft saved after a transfer would have written the old address
  back. The PATCH API still accepts ownerEmail for other callers.
- Helpers + tests: src/lib/ownerTransfer.js, tests/ownerTransfer.test.js.
  The route and panel were not exercised against real Firebase here.

### 28.10 — twins bar mitzvah: guests pick which boy they bless

Lord: a new event type for twins, where the QR landing offers
"ברכו את דניאל" / "ברכו את נועם" (and a blessing for both).

- `eventType: 'twins_bar_mitzvah'` (eventTypes.js, blue default, copy in
  all four message files). Names: `celebrantName` = first twin,
  `celebrantName2` = second (new, PATCH whitelist + GET round trip).
  `celebrantNameHe` is ignored for twins on purpose — a stale value from a
  former plain bar mitzvah would put the wrong name on a button.
- Landing `/wedding/[id]`: with both names set, two marble buttons + a
  quieter "ברכה לשניהם", linking to `/photo?for=a|b|both`. With a name
  missing it falls back to the single CTA.
- Blessing form: a twins event renders as `bar_mitzvah` addressed to the
  chosen boy ("בשביל נועם" / "בשביל דניאל ונועם"), so every layout and
  design works unchanged. A three-way `TwinPicker` under the title lets
  the guest switch; no `?for=` → both.
- The entry gets `blessFor: 'a'|'b'|'both'` (offline queue → uploadEntry),
  only on twins events. 7 fields, inside isValidEntry's `size() <= 12`.
- Shown as a chip ("לדניאל" / "לשניהם") in the owner's ניהול ברכות and on
  the manage-link page. NOT printed in the book — the book pages do not
  know about `blessFor` yet.
- Checked in a real browser against a mocked event doc (garden + night):
  landing buttons, picker, and the queued entry carrying `blessFor`.
- Helpers + tests: src/lib/twins.js, tests/twins.test.js.

### 21.10 — photo required per event, AI helper off, the manage link

Lord, three asks.

**Photo required (per event).** `photoRequired: true` on the wedding doc,
set in /admin → event panel → "תמונה בברכה: לא חובה / חובה" (PATCH whitelist
+ GET round trip in /api/admin/weddings, strictly boolean, default off).
The guest page reads it, shows "(חובה)" instead of "(לא חובה)", and a send
without a photo shows `photoRequiredNudge` instead of submitting; the
"image processing failed — save without photo?" fallback is skipped for
these events. Client-side only: firestore.rules `isValidEntry` could
enforce it server-side (read the wedding doc's `photoRequired`), but rules
are not deployed from here.
Found on the way: the classic two-card layout (poker, romantic wedding,
night/dawn framed designs) only rendered its send button next to a chosen
photo, so on those designs a photo was already de facto required while
the label said optional. It now has a send button without a photo too.
Not looked at in a browser on the framed designs (no Firebase env here).

**AI writing helper off.** `BlessingAssist` is no longer mounted on the
guest page; the component stays in src/components/BlessingAssist.

**The manage link** (`src/lib/manageLinks.js`, `/api/manage/[token]`,
`/manage/[token]`). An `arrange_links` doc with `scope: 'manage'` — same
closed collection, same revocation, and /arrange/[token] accepts it for
drag-ordering. Old docs have no scope and stay arrange-only; the manage
API 404s them. Per blessing: edit name/text, swap or add a photo (to
`imageUrlOverride`, never over the guest's file; URL must be our storage
AND `weddings/<id>/`), undo the photo, remove (copied to
`weddings/{id}/entries_trash/{entryId}` in the same batch, then deleted —
undo on the page, and recoverable by us after), move. Blank pages: move
only. /admin event panel: "קישור ניהול ברכות לבעלי הספר" above the arrange
panel, same component with `scope='manage'` and its own WhatsApp text.

### 11.10 (later) — finding and moving the blank page in ניהול ברכות

Blank pages were always in the owner's list and draggable, but a blank
page with a full-page photo rendered as an empty "ללא תוכן" card with the
blessing actions on it — unrecognisable, and "הוסף תמונה" would have
written a guest-photo field onto a page that paints its photo as the
background. Lord asked to be able to move it from there.

- `BlankPageCard` (card view): the full-page photo (`blankPagePhoto(entry)`
  = `pageStyle.backgroundUrl`, blank pages only) with its crop anchor, or
  a dashed "רק הרקע של הספר" leaf; "מקום N מתוך M"; actions are only
  לראש / מעלה / מטה / לסוף / העבר למקום… / הסר עמוד. The photo itself is
  changed in the viewer's page editor, and the card says so.
- Reorder mode shows the same thumbnail and "עמוד תמונה" / "עמוד ריק".
- `MoveToPlace` ("העבר למקום…", typed 1-based position) on every card and
  every reorder row — the list is paginated and drag only works inside
  the visible page, so a page inserted at the end of a long book was six
  pages of cards from where it belonged. `moveToIndex(list, id, i)` in
  entryKinds.js is the pure move; `moveEntry` now also takes an index.

### 8.10 — the QR code, from the event itself

Lord: in the super-admin table, open an event → mint its QR right
there, then colour it "a little". The dynamic QR machinery already
existed (`qrcodes/{code}` → `/q/<code>` redirect, `/admin/qrcodes`),
but minting meant leaving the event and typing its id into a form.

- `QrCodePanel` in `WeddingDetailPanel` ("ברקוד QR לאירוע", above the
  digital edition): lists this event's codes (`GET ?weddingId=`), mints
  with `POST` (label = the event's couple label), previews with
  `react-qr-code` (already a dependency, used in the portal).
- Design = `{dark, light, margin}` only (`src/lib/qrStyle.js`): six
  presets in the brand palette, two colour pickers, a quiet-zone slider.
  No logo, no gradient, no inverted code — `qrStyleProblem` refuses a
  pair under 3:1 or light-on-dark, because phone decoders assume dark
  modules on a light field. All six presets were decoded with OpenCV
  before shipping.
- `PATCH /api/admin/qrcodes {code, style}` stores the normalized style
  on the doc; `GET /api/admin/qrcodes/png` takes `dark`/`light`/`margin`
  (hex without `#`) and, with no query, falls back to the saved style —
  so a re-download next year matches the printed sticker.
- 10.10, Lord: "a real hex field, and density — a few styles, not a
  zoo". Style grew `ec` (L/M/H = דליל/רגיל/צפוף ועמיד; the EC level IS
  the density, L is the smallest matrix) and `shape` (square/rounded/
  dots). The drawing moved to ours: `qrSvg(modules, style, px)` in
  qrStyle.js, used by the panel preview (`qrcode`'s browser `create()`
  → `<img>` data URI) and by the PNG route (`sharp` rasterises the same
  SVG), so preview and file are one picture. Module edges snap to whole
  pixels — fractional edges at 1200px made OpenCV miss square L/M codes
  that it read fine at 300px. Finder patterns stay square-ish in dots
  mode. All 54 shape×density×colour renders decode (OpenCV), at 300 and
  1200px, before this shipped.

---

### 23.11 — sales agent: one product, and the printed book is 22x22

Bar's calls, made in chat on 23.11: the printed book is 22x22 cm (the catalog said 21x21), and the
690 digital-only book and the 300 upgrade are dropped. `catalog.js` has one package, the printed
book (990 in total, 190 deposit, 800 at print approval); the digital book and PDF are stated as
included. `explicitPackageChoice` still returns 'digital' for a digital-only wish, but
`confirmedPackageId` turns that into "no confirmed package", so the policy answers with the
one-book line (`clarify_package`) and never sends a digital checkout, and an older printed choice
is not resent as if it were the latest wish. The model may no longer quote 690 or 300
(`allowedPrices`). Commits 04d45d8 and 92f8c4f. Not touched: the opening's price image lives in the
opening template, outside this repo, and may still show 690/990.

### 23.11 — guest thank-you screen, and covers that are never blank

`/wedding/[id]/thanks` shows how many blessings the book has (from 5 up, real count), a
copy-link button and an offer with a real book and the deposit terms (d22efd2). Every event type now
has a finished cover in `public/covers/<key>.webp` (`src/lib/defaultCovers.js`); `BookCoverTemplate`
and the portal thumbnail paint it when nothing dressed the cover (no photo, no cover background, no
texture, no typed text; an explicit `coverTexture: 'none'` stays plain). Nothing is written to the
events: it is a render-time fallback, so existing cover-less books get a cover on deploy.

## The WhatsApp sales agent — shipped and live

A Claude-powered salesperson that answers WhatsApp on the business
number, qualifies, sends the demo and payment links, follows up, and
hands over to Lord when it should not answer.

**Shape.** Make is a dumb pipe; all logic is in this repo.
WhatsApp Cloud (Watch Events) → Make → `POST /api/sales-agent/reply` →
`{ sendText, sendImage, notifyOwner }` → Make sends it back.
Make scenario `9630287` on eu2.make.com, **Active**.

**Files.**
- `catalog.js` — the ONLY facts the agent may state. Prices, links,
  photos. Change a price here and the bot changes.
- `prompt.js` — assembles the system prompt from catalog + journey +
  experiment arm + what the CRM knows about this lead.
- `journey.js` — a written brief per funnel stage. Only the CURRENT
  stage is injected. This is the file to edit when a conversation goes
  badly; it is fixable the same afternoon, unlike the A/B test.
- `experiments.js` — four opening variants, assigned by phone hash.
  Refuses to name a winner until both leading arms clear 30 leads AND
  the gap beats the noise. Do not weaken that.
- `agent.js` — model call, JSON parsing that fails toward handoff, and
  `sanitizeReply()` which strips em dashes, markdown and surplus emoji.
- `leadsCore.js` — the PURE half of the CRM. Anything testable lives
  here, because `leads.js` boots firebase-admin and cannot be imported
  by a test.
- `leads.js` — Firestore `sales_leads/{phone}`.
- `digest.js` — the morning summary.

**Three ways the bot shuts up.** A human replying in the chat (detected
via Meta's echo, told apart from our own sends by comparing text to the
last assistant turn), an existing customer writing in, and the owner
muting it from his phone. All in `reply/route.js`, in that order, before
the model is ever called.

**Spend is metered here, not read from a dashboard.** `pricing.js` holds
the published rates; every model call is costed from the `usage` block it
returned and rolled into `sales_usage/{date}` plus a `_totals` document.
That buys cost per lead and cost per closed deal, which no provider
dashboard can give. Two things it is not, both said on screen: it counts
only what this app spends since counting began, and the rates are
hardcoded, so a price change makes it wrong until someone edits the file.
`RATES_CHECKED_ON` is the honesty marker.

**Follow-ups chase on a widening ladder, not a timer.** `followupPolicy.js`
owns every timing decision: 1 / 3 / 7 days, floors per stage so a fresh
quote gets air, scaled by how close the event is, and stopped dead once
the event has passed. Three attempts, the last one explicitly written as
a goodbye rather than a nudge. Quiet hours are Israel's: nothing before
09:00 or after 21:00, nothing Friday afternoon, nothing on Saturday at
all. `/api/sales-agent/followups` composes them; something external has
to call it. Outside Meta's 24h window only an approved TEMPLATE can be
sent - `withinWindow` on each item says which case it is, and ignoring
that is why follow-up automations appear to work and then silently stop.

**Admin.** `/admin/sales-leads` — triage strip, transcript, per-lead
actions, the experiment panel, and a button that sweeps the synthetic
`9725000009xx` test leads.

**Owner commands** from Lord's own number (needs `SALES_AGENT_OWNER_PHONE`):
`שקט <phone>`, `בוט <phone>`, `סטטוס <phone>`, `דוח`.

**Make sends broken JSON, and that is handled here.** The HTTP module
builds the body by interpolating values into a raw string, so a newline
or a quote in a customer's message makes it stop being JSON. That cost a
real lead on 8 August: two-line message, 400, no reply, no alert.
`inbound.js` repairs it by finding the known keys and taking the values
between them verbatim. The tidier fix is `toJSON()` in Make, still not
applied because it cannot be verified without a live message and it
fails loudly in the wrong direction. If it is ever applied, `inbound.js`
costs nothing - valid JSON never reaches the repair path.

**Env:** `ANTHROPIC_API_KEY`, `SALES_AGENT_SECRET`, `SALES_AGENT_OWNER_PHONE`,
`CRON_SECRET`, `OPENAI_API_KEY`, optional `OPENAI_IMAGE_MODEL`. Secrets are Lord's to enter — do not type them into forms.

**Open:** the daily digest push needs a WhatsApp template `wt_daily_digest`
(UTILITY, Hebrew, 4 single-line variables) because free-form business-
initiated messages die outside Meta's 24h window. `דוח` works today
without it. The same window limit applies to the handoff alerts.

---

## Social — in progress, NOT wired to any account

Nothing has ever been published. Instagram is `weddingtales.il`.

- `social/contentPlan.js` — six post angles on a deterministic rotation,
  each paired with a photo of a book we actually printed. **Done, tested.**
- `social/compose.js` — programmatic Hebrew overlay via satori + sharp.
  **Working, but Lord has asked to drop this approach**: he wants the
  image model to produce the picture with the caption baked in.
- `social/imagePrompt.js` — builds the request to gpt-image-1. Refuses
  to ask for a caption it expects to come back broken (too long, mixed
  script, digits, more than one line) and asks for a wordless picture
  instead. **Done, tested.**
- `/admin/social-preview` + `/api/social/preview` — the four test
  renders, one per request because four in a single serverless
  invocation times out and returns nothing at all. **Built, never run**:
  it needs `OPENAI_API_KEY` in Vercel, which is Lord's to add.

**Before deleting compose.js, know what it cost to learn.** Satori does
not implement the Unicode bidi algorithm, so Hebrew rendered fully
reversed until `toVisualOrder()` was added; the Latin wordmark rendered
as empty boxes until a Latin font subset was registered under its own
family name. Multi-line RTL headlines still wrap in the wrong order
(wrap first in logical order, then reorder per line — not done). If the
image model turns out to mangle Hebrew, this file is the fallback and
those three lessons are why it works.

**Next:** open `/admin/social-preview`, press the button, look at the
four pictures. If the Hebrew is clean the caption stays inside the
image; if it breaks, the caption moves under the picture and the images
go out wordless. That one look decides the architecture and nothing
after it should be built before it. Then: caption writing, an approval
queue (he approves before publish — agreed, at least for the first
month), and a Make scenario publishing via Make's own approved IG/FB
connectors, so no Meta App Review is needed.

---

## Working in this repo

`.git/index.lock` gets orphaned because the Cowork bridge cannot delete
files. Any plain `git` command through `device_bash` leaves one behind
and blocks VS Code. Always set `GIT_INDEX_FILE` to a path in `/tmp`, and
write `.git/refs/heads/main` directly instead of `git commit`.

Tests: `npx vitest run tests/`. The sales agent and social suites are
pure by design — keep them that way.

## שלא ייפול בין הכיסאות (sweep.js)

הסולם ב-`followupPolicy.js` מטפל רק בליד שיש לו `followUpAt`. הבעיה
האמיתית היא ליד שאיבד את השדה הזה: כתיבה שנכשלה אחרי שהתשובה כבר
יצאה, סטטוס שנערך ידנית בטבלה, או handoff שפג. אף אחד מהם לא זורק
שגיאה, ואף אחד מהם לא מופיע בשום לוג — והתוצאה תמיד זהה: מישהו שאל
על ספר ברכות ולא שמע יותר כלום.

`src/lib/salesAgent/sweep.js` מפריד שני מקרים שדורשים טיפול הפוך:

- **orphan** — ליד חי בלי צעד הבא, לא מסומן human, פחות מ-3 ניסיונות,
  והמגע האחרון לפני יותר מ-36 שעות. חוזר לסולם אוטומטית
  (`reviveOrphans` ב-`leads.js` כותב `followUpAt: today` + `revivedCount`).
- **stale handoff** — מישהו סימן שצריך בן אדם, וה-48 שעות עברו. הבוט
  **לא** ממשיך את אלה לעולם. הן עולות ל-Lord כרשימה (`handoffAlert`),
  כי handoff קורה כשמישהו כועס או ביקש אדם, ובוט שמחכה יומיים ואז חוזר
  לשיחה בעליזות גרוע מבוט שלא העביר מלכתחילה.

`revivedCount` שווה מבט מדי פעם: אם אותם לידים ניצלים שבוע אחרי שבוע,
משהו למעלה מפיל כתיבות ורק המונה הזה יראה את זה.

### הריצה היומית

`/api/sales-agent/followups` עושה עכשיו שלושה דברים בסדר הזה: sweep
(מחזיר orphans לתור באותה ריצה), chase (כותב פולו-אפ אמיתי לכל מי
שבתור), escalate (מחזיר `alert` ל-Lord על handoffs תקועים, ו-`null`
ביום נקי — התראה שמגיעה כל בוקר עם 0 היא התראה שמפסיקים לקרוא).

מכבד את `sendableNow()`: בשבת ומחוץ ל-09:00–21:00 הראוט מחזיר
`{ok:true, skipped:'shabbat'}` ולא שולח כלום. הלידים נשארים due כי
`dueFollowUps` משווה ב-`<=`, אז שבת מדולגת הופכת לשליחה בראשון בבוקר.

מי קורא לזה: Vercel cron ב-`vercel.json`, `30 7 * * *` UTC = 10:30
שעון קיץ / 09:30 שעון חורף. עד עכשיו המנוע היה קיים ואף אחד לא קרא לו,
וזה היה הפער האמיתי.

`?dry=1` מרכיב הכל בלי לסמן כלום כנשלח ובלי להחיות אף ליד, ומתעלם
משעות שקטות — הנקודה שלו היא להסתכל.

## מה הוסר מהסופר-אדמין

Lord ביקש להעיף שלושה מסכים שלא היו רלוונטיים יותר:

- `/admin/landing` + `/api/admin/landing` — עורך דף הנחיתה השיווקי.
- `/admin/analytics` + `/api/admin/analytics` — "סטטיסטיקה חיה".
- `/admin/pipeline` — "לוח הפקה", ואיתו `/admin/board` (גרסה חדשה
  יותר של אותו לוח, שהייתה נגישה רק מקישור בתוך pipeline והייתה
  הופכת למסך יתום).

מה שנשאר וחשוב לדעת:

`site_config/landing` **עדיין נקרא** על ידי `/landing` הציבורי. הדף
ממשיך להיראות בדיוק כמו שהוא, עם מה שנשמר בפעם האחרונה — פשוט כבר אין
מסך שכותב לשם. שינוי בדף הנחיתה מעכשיו הוא שינוי בקוד.

`productionStatus` על מסמך wedding עדיין נכתב מעורך האירוע ב-`/admin`.
רק הלוח שהציג אותו נעלם, לא השדה.

`/api/admin/wedding-stats` ו-`/api/admin/stats-tokens` **נשארו** — הם
משרתים את פאנל האירוע הבודד ואת דף הסטטיסטיקה לזוג, לא את המסך שהוסר.

הקבצים לא נמחקו מהדיסק אלא הועברו ל-`_to_delete/` (ה-mount של OneDrive
חוסם unlink), והתיקייה ב-gitignore. מבחינת git הם מחוקים. אפשר למחוק
את התיקייה ביד.

### ונוסף

כפתור **תוכן לרשתות** בתפריט העליון → `/admin/social-preview`. המסך
מייצר את הפוסטים ומראה מה חזר; הוא לא מעלה לאינסטגרם בעצמו עדיין.

## הבוט: מחיר, מדיה, ולמידה

### "לורד" יצא ללקוחות
היה קשיח בשני מקומות — ההודעה שנשלחת ללקוח קיים, והשורה שמסבירה שאפשר
לקבל בן אדם. עכשיו `BUSINESS.ownerName` מ-`process.env.SALES_AGENT_OWNER_NAME`,
ובלי הגדרה נופל ל"מישהו מהצוות" / "הצוות". יש טסט שנכשל אם המילה חוזרת
לפרומפט.

### מחיר
הכלל של Lord: מי ששאל מחיר מקבל מחיר, בלי לקדם שאלות לפני. שלושה
שינויים:
1. `selling.js` — `SELLING_CRAFT`, המדריך שאומר את זה בפירוש, יחד עם
   קריאת מה שהצד השני באמת רוצה לשמוע, קידום השיחה, וסגירה.
2. שלב 0 ב"מהלך המכירה" בפרומפט, לפני כל שאר הסדר.
3. רשת ביטחון דטרמיניסטית: `priceDodged(incoming, messages)` בודק אם
   הלקוח שאל מחיר והתשובה חזרה בלי מספר, ואם כן `reply/route.js`
   מוסיף הודעה שנייה עם המחירים מהקטלוג. הפרומפט אומר את זה בארבעה
   מקומות ותחת לחץ המודל עדיין מתחמק, אז זה לא עוד פסקה.

### ספריית מדיה
`sales_media` ב-Firestore + `mediaLibrary.js` (טהור, נבדק). שש התמונות
ב-`catalog.js` נשארות כרצפה, וכל מה שמעלים מצטרף אליהן. המודל רואה
רשימה אחת ולא יודע מה מאיפה.

העלאה: הדפדפן מעלה ישירות ל-Firebase Storage תחת `sales-media/` ורק
ה-URL נשלח ל-API. סרטון 16MB דרך פונקציה של Vercel נתקל בתקרת 4.5MB
ונופל כ-413 אטום אחרי שהמשתמש כבר חיכה להעלאה כולה.

מגבלות וואטסאפ נאכפות בשלושה מקומות (UI, API, storage.rules): תמונה עד
5MB JPEG/PNG, סרטון עד 16MB MP4.

השדה `when` הוא היחיד שהמודל קורא כהוראה, ולכן הוא חובה — נכס בלי הסבר
מתי לשלוח אותו הוא נכס שלא נשלח או שנשלח לאדם הלא נכון.

סרטון מגיע ב-`sendVideo` / `sendVideoCaption` / `hasVideo` נפרדים,
כי זה מודול אחר בוואטסאפ. **צריך להוסיף מודול וידאו ב-Make** — עד אז
`hasVideo` פשוט תמיד false ושום דבר לא נשבר.

### מדידה
שני מונים על כל נכס: `replied` (הלקוח כתב בחזרה תוך 24 שעות משליחה)
ו-`won` (השיחה נסגרה בעסקה). ה-win מיוחס לכל מה שנשלח בשיחה, לא
לאחרון — last-touch כאן היה נותן את הקרדיט למה שנשלח הכי קרוב לקישור
התשלום.

מתחת ל-8 שליחות המסך מציג ספירה ומסרב להציג אחוז, ו-`performanceNote`
לא נכנס לפרומפט בכלל. אחוז מענה של 100% על שתי שליחות הוא המספר הכי
מטעה שדשבורד יכול להדפיס, וההחלטה שהוא מייצר — למחוק משהו שעבד — לא
הפיכה. גם כשיש מספיק, הניסוח לפרומפט הוא "זה מידע, לא הוראה", כי כלל
שגובר על רלוונטיות ישלח ספר חתונה למישהי ששואלת על בת מצווה.

### תוקן אגב
`isFinalAttempt` היה קיים ואף אחד לא העביר אותו — כל פולו-אפ שלישי
נכתב כעוד תזכורת במקום כפרידה.

### שלוש התמונות שהבוט שולח הכי הרבה

Lord שלח שלוש והן ראשונות ב-`MEDIA` — הסדר הוא משקל, המודל קורא מלמעלה:

- `upload_screen` — מסך העלאת הברכה בתוך טלפון. הנכס היחיד שמראה את
  המוצר מהצד של האורח, על מסך, שזה בדיוק איפה שהוא יפגוש אותו. עונה
  על "זה מסובך לאורחים?" / "צריך אפליקציה?".
- `cover_personalised` — כריכה אמיתית עם שם ותמונה. עונה על "זה באמת
  יהיה שלנו?" מהר יותר מכל משפט על התאמה אישית.
- `book_open_spread` — ספר פתוח. עונה על ההתלבטות שיושבת בדיוק בין
  החבילה הזולה לזו שמשלמת: "המודפס שווה את ההפרש?".

הפרומפט שונה במכוון לכיוון של **לשלוח יותר**. הנוסח הקודם אמר "תמונה
אחת מספיקה, שתיים זה כבר הרבה"; עכשיו הוא אומר ששתיים או שלוש במקומות
הנכונים זו שיחה טובה. עדיין אסור בהודעה הראשונה, ואסור אותה מדיה
פעמיים.

`tests/salesMediaFiles.test.js` הולך על כל URL ב-`MEDIA` ובודק שהקובץ
באמת קיים תחת `public/`. אף שלב אחר בשרשרת לא בודק את זה — המודל בוחר
מפתח, הראוט מעביר URL ל-Make, ווואטסאפ היא הראשונה שמסתכלת. קובץ חסר
מגיע ללקוח כהודעה בלי תמונה, בשקט. בדיוק זה קרה פעם עם ה-webp של
הסושיאל.

ושינוי קטן בלוגיקה: סטטיסטיקה מוצגת עכשיו לפי **אם יש נתונים**, לא לפי
מאיפה הנכס בא. המונים ממילא נכתבים לפי מפתח ולא אכפת להם אם הוא מהקוד
או מהעלאה, אז שלוש התמונות האלה נמדדות מהיום הראשון.

## מספרי עמודים בניהול ברכות

`src/lib/bookPageIndex.js` — מחשב לאיזה עמוד בספר המודפס כל ברכה נופלת,
ומציג את זה כתגית על הכרטיסייה ובשורת הסידור מחדש.

**למה זה לא טריוויאלי:** מיקום הכרטיסייה הוא לא מספר העמוד. ברכה ארוכה
עם תמונה מתפצלת לשני עמודים (`autoSplit` או `forceSplit` פר-ברכה),
`entriesPerPage: 2` דוחס שתי ברכות לעמוד אחד, `photoLayout: 'smart'`
ממזג שתי תמונות פורטרט, ו-`padToSpread` מכניס דפים ריקים שתופסים מספר
ולא שייכים לאף אחד. כרטיסייה 14 היא בקביעות עמוד 19.

**נגזר, לא נשמר.** כל גרירה וכל פיצול מזרימים מחדש את כל הספר. מספר
שמור היה הופך לשקר בטוח לכל ברכה שאחרי העריכה, תוך שנייה.

**איזו מוסכמת מספור.** `expandBookPages` מחזיר מערך מאונדקס-0 בלי
מספרים; המיקום *הוא* העמוד. מה שהופך את זה למספר לבן אדם היא מוסכמה,
ובקוד יש היום **שתיים**:

- `picabook-export` (הספר הריבועי 20×20 — המוצר בפועל) רץ על הברכות
  בסדר האדמין, עם `padToSpread: true, spreadOffset: 1`, ומקבץ קבצים
  `index + 1`. **זו המוסכמה שבחרתי**, ו-`PRINT_LAYOUT` בקובץ הוא בדיוק
  אותם דגלים.
- מסלול ה-PDF של Lulu ב-`/viewer` עושה `entries.reverse()` לפני
  ההרחבה, ואז מרנדר לפי סדר המערך. כלומר עמוד 1 שלו הוא **הברכה
  האחרונה** בסדר האדמין — הפוך מ-Picabook.

⚠️ **זה אומר ששני מסלולי ההדפסה מייצרים את הספר בסדר הפוך זה מזה.**
לא נגעתי בזה כי זו שאלה על המוצר ולא באג של מודול אחד, אבל צריך
להכריע: או ש-Lulu מדפיס הפוך, או שהוא בכוונה מוגש הפוך בגלל כריכה RTL.
עד שזה יוכרע, התגית אומרת את המספר של Picabook.

יש טסט שקורא את הקוד של `picabook-export` ומוודא שהוא עדיין קורא ל-
`expandBookPages` עם אותם דגלים. הערה בסגנון "שמרו על סנכרון" היא לא
מנגנון; זה כן.

**מוצג לסופר-אדמין בלבד** (`adminUser`). המספרים זזים בכל סידור מחדש,
ומספר שרץ מול הזוג מזמין "תעבירו את אמא לעמוד 5" לספר שעוד לא עוצב.

## דריסות עיצוב פר-עמוד

`src/lib/pageStyle.js` + `entry.pageStyle` ב-Firestore. עמוד בודד יכול
לחלוק על עיצוב הספר: ריווח תמונה, גודל, חיתוך, מסגרת, רקע, ריפוד,
טיפוגרפיה.

**הדריסה דלילה.** היא מחזיקה רק את המפתחות שנעלו במפורש, וכל השאר ממשיך
לרשת. זה מה שהופך את זה לבטוח: החלפת פריסט עדיין מעצבת מחדש כל עמוד,
כולל עמודים עם דריסות, בכל ציר שלא ננעל ידנית. בלי זה, "תיקנתי עמוד
אחד" היה הופך ל"העמוד הזה קפא ב-2026".

**מה אסור לדרוס:** `autoSplit`, `splitThreshold`, `entriesPerPage`,
`photoLayout`. הם מחליטים אילו עמודים *קיימים*, ונצרכים על ידי
`expandBookPages` הרבה לפני שנבנה אובייקט עמוד. דריסה שלהם היא מעגלית —
העמוד שמבקש להתחלק אחרת לא קיים עד שהחלוקה כבר רצה. חסומים ברשימה
לבנה, לא בתיעוד, ויש טסט שנכשל אם מישהו יוסיף אותם.

**נקודת המיזוג אחת:** `BookPageTemplate` בשורה הראשונה. כל 12 מקומות
הרינדור — הפליפבוק, המהדורה הדיגיטלית, שלושת ייצואי ה-PDF, ייצוא
Picabook, התצוגה בדף התודה — עוברים דרך הקומפוננטה הזאת. מיזוג אחד שם
הוא ההבדל בין שהעבודה של Lord תופיע בכל מקום לבין שתופיע במסכים שמישהו
זכר לתקן.

הסדר קריטי: המיזוג רץ **אחרי** הרזולוציה של הקורא (כולל
`withNoCropOverride`) ו**לפני** `resolvePhotoStyle`. זה מה שמאפשר לעמוד
אחד לחתוך בתוך ספר במצב אלבום — ההוראה הספציפית יותר מנצחת.

**הכתיבה דרך שרת** (`/api/entries/page-style`), כי
`firestore.rules` אוסר `update` על entries. שים לב: יש בקוד קריאות
`updateDoc` מהלקוח ל-entries (מיסגור תמונה, `forceSplit`) שאמורות
להיחסם לפי הקובץ הזה. או שהחוקים בפרודקשן שונים מהריפו, או שהן נכשלות
בשקט. **שווה בדיקה.**

**ה-UI** ב-`/wedding/[weddingId]/viewer` מתחת לרייל העיצוב הגלובלי,
סופר-אדמין בלבד. כל פקד מתחיל *בירושה* ומציג את הערך של הספר; ברגע
שמזיזים אותו הוא נעול, אומר את זה, ויש דרך חזרה — פר-פקד ולגמרי. תצוגה
מקדימה חיה מרנדרת את ה-`BookPageTemplate` האמיתי עם הסגנון הממוזג
האמיתי, כי כל דבר פחות מזה זה לעצב מול קירוב ולגלות אצל המדפיס.

`bookPages.js` בונה את עמוד התמונה של פיצול שדה-שדה, אז `pageStyle`
נוסף שם במפורש. בלי השורה הזאת פיצול עמוד היה מוחק בשקט את העבודה
בדיוק על החצי שכיווננו.

## ביקורת השיחות האמיתיות (11.8) ומה תוקן בעקבותיה

נקראו: מאיה (נסגרה על מודפס), חני (מוכן לשלם), Hasid (נפסל בצדק —
אירוע בלי סמארטפונים), שירלי (מהיום). הכתיבה עצמה טובה — מחיר ניתן
מיד כששאלו, עברית טבעית, פסילה מכובדת. שלוש תקלות התנהגות חזרו:

1. **הצעה להראות בלי לשלוח.** שירלי ביקשה את הסרטון מהמודעה; הבוט ענה
   "יש לי תמונות של ספרים אמיתיים, אשמח להראות לך" — עם image: null.
   72 קריאות מודל, אפס תמונות. זו אותה פתולוגיה של התחמקות מהמחיר:
   המודל מספר על היכולת במקום להשתמש בה. תוקן ב-`mediaGuard.js` —
   רשת דטרמיניסטית: לקוח ביקש לראות או שהבוט הבטיח להראות ⇒ מוצמדת
   התמונה הנכונה לפי סוג האירוע והשאלה. וידאו לעולם לא נבחר אוטומטית.
2. **חזרתיות.** חני קיבל את קישור התשלום שלוש פעמים, ו"איך קוראים לבן
   המצווה?" פעמיים בלי מענה. נוספו כללי אל-תחזור ל-CONVERSATION_CRAFT.
3. **באג הפרסר** (תוקן בקומיט הקודם): מפתח מדיה שהועלה נפסל מול ששת
   הקבועים.

מודול התמונה ב-Make קיים (מודול 10, פילטר "הסוכן ביקש תמונה") — הצנרת
לא הופעלה מעולם כי המודל לא בחר. עם ה-guard זה אמור להישלח בפועל;
לוודא בשיחה הבאה.

### פולו-אפים — גילוי חשוב

ה-cron של Vercel קרא לראוט שמרכיב הודעות, **מסמן אותן כנשלחו, ומחזיר
JSON לקורא שאין לו ידיים**. Vercel cron לא שולח וואטסאפ. אילו
CRON_SECRET היה מוגדר, כל בוקר היו "נשלחים" עד 25 פולו-אפים לשום מקום.
זה שהיו 26 ממתינים זה מה שחשף את זה — ה-cron קיבל 401 כי הסוד לא הוגדר.

תוקן: הראוט מזהה מי הקורא. Make (סוד משותף) — כמו קודם, הקורא שולח.
אחרת, אם מוגדרים `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID` — הראוט שולח
בעצמו (`whatsapp.js`, Graph API): טקסט + תמונה בתוך חלון 24ש; מחוץ
לחלון השליחה נכשלת, הליד נשאר due, והשגיאה על ה-item. בלי אף אחד
מהשניים — מרכיב בלבד, לא מסמן כלום, ומחזיר `delivery: 'none'` עם
אזהרה. שקר על משלוח הוא הדבר היחיד שאסור.

**מה Lord צריך להגדיר ב-Vercel:** `CRON_SECRET` (כל מחרוזת),
`WHATSAPP_TOKEN` (טוקן קבוע של system user מ-Meta Business),
`WHATSAPP_PHONE_ID` (המזהה של 972515350253). ואז ה-cron של 10:30
באמת שולח.

**הסרטון מהמודעה:** לקוחות מבקשים אותו בשם. להעלות אותו למסך המדיה
(עד 16MB MP4) + מודול וידאו ב-Make, ואז הבוט יוכל לענות עליו במקום
להתנצל.

## סטטוס תפעולי (10.8) — וואטסאפ, סביבה, והתקרית

**סביבה ב-Vercel:** `CRON_SECRET` (הערך שהוגדר שונה מהמחרוזת שנשלחה
בצ'אט — לא קריטי, ה-cron של Vercel מזריק אותו בעצמו), `WHATSAPP_PHONE_ID=1158941773964795`,
`WHATSAPP_TOKEN` (system user "WeddingTales", אפליקציית **WT Sales
Messaging** שנוצרה היום עם use case של WhatsApp, טוקן ללא תפוגה,
הרשאות messaging+management, ה-WABA "בר מספר הברכות" משויך). אומת:
`whatsappConfigured: true`.

**מגבלת חשבון ב-Meta מאז 24.5:** "החשבון הושבת כי האתר הרשום לא
נמצא" — למרות שהאתר חי. עודכן פרופיל העסק (אתר:
app.weddingtales.co.il/lp, כתובת מלאה) והוגש ערעור. עד להסרה: אין
פתיחת שיחות יזומות. שיחות נכנסות דרך Make ממשיכות לעבוד בפועל.

**תקרית ה-dry run (מתועדת גם בקומיט f508170):** ההרצה רצה על הקוד
שלפני התיקון ושלחה בפועל דרך ה-API. Meta החזירה 200 על כל 25 (ה-API
אסינכרוני — קבלה ≠ מסירה). 24 מתוך 25 היו מחוץ לחלון 24ש ולכן ייכשלו
במסירה ולא יגיעו לאף לקוח. אחת — Kateryna Curiel — הייתה בתוך החלון
וכנראה קיבלה את הפולו-אפ ("היי, רק רציתי לבדוק אם הספקת לראות את
הדמו..."). טקסט לגיטימי; הסיכון היחיד: היא לא סומנה (בגלל שאר שערי
ה-dry) ולכן ה-followUpAt שלה הוזז ידנית ל-12.8 כדי למנוע כפילות מחר.
ההודעה גם לא כתובה ב-turns שלה — אם תענה, הבוט לא יזכור שהוא שלח.

**ריצה מלאה של 25 לידים ארכה 28.5 דקות** על הקוד ללא timeout — כל
שליחה מחוץ לחלון כנראה נתלתה דקות. עם ה-timeout של 15ש בקוד הנוכחי
הריצה חסומה ב~2-3 דקות. `maxDuration: 60` בראוט לא נאכף בפועל (Fluid).

**מה נשאר לבוט:**
- ברגע שהמגבלה תוסר: להריץ פולו-אפים (26 ממתינים, dry קודם), ולבדוק
  שליחת תמונה בשיחה חיה (mediaGuard פרוס אך טרם נצפה בפעולה).
- תבנית `wt_followup` (MARKETING) — תנאי לפולו-אפים מחוץ לחלון 24ש.
  חסום עד הסרת המגבלה.
- סרטון המודעה מפייסבוק: להעלות למסך המדיה + מודול וידאו ב-Make.
- טסט תגובות אינסטגרם (Advanced Access) — פתוח מהשבוע שעבר.


## פתיחות מגוונות (סבב משוב שני של Lord)

הזרועות ב-`experiments.js` הוחלפו בשבע גישות שונות באמת, לפי הבקשה
המפורשת שלו: קצר-ושאלה, דמו מיד, **דוגמה אישית מתמונה** ("שלחי תמונה
ואכין דוגמה"), **הצעת שיחה** ("מתי נוח שנדבר?"), **העוזר האישי**,
**תמונות קודם** (תמונה כבר בהודעה הראשונה — ההנחיה גוברת על האיסור
הכללי), ומחיר מראש. `value_then_ask` הוסרה. שבע זרועות לומדות לאט
מארבע — הוא בחר רוחב על פני מהירות במודע.

שתי זרועות מסתיימות ב-handoff בכוונה (דוגמה מתמונה, קביעת שיחה):
את הדוגמה ואת השיחה עושה בן אדם. תפקיד הבוט להשיג את הכן ולהעביר.

⚠️ פער ידוע: הודעת מדיה נכנסת (תמונה מהלקוח) מגיעה מ-Make בלי טקסט
והראוט שותק עליה. בזרוע photo_sample זה אומר שלקוח ששלח תמונה עלול
לקבל שקט. עד שנחווט זיהוי מדיה נכנסת ב-Make (למפות את סוג ההודעה
ולא רק טקסט), ה-handoff קורה כשהם *מסכימים* בטקסט; אם שלחו תמונה
ישר — זה ייתפס בסריקה של הליד או בעין של Lord בפאנל. לתקן בהמשך:
מודול Make שמעביר גם type + media id.


## החלפת תמונה בעמוד בודד

`src/lib/entryPhoto.js` + `imageUrlOverride` / `imgAspectOverride` על
מסמך ה-entry. בעורך העמוד ב-viewer יש עכשיו שדה "התמונה בעמוד":
תמונה ממוזערת, בורר קובץ להחלפה, ו"חזרה לספר" שמשחזר.

**התמונה של האורח לא נדרסת לעולם.** ההחלפה יושבת בשדה נפרד ומנצחת
בקריאה; שחזור הוא החזרת שדה ל-null, לא שחזור נתונים. זו התרומה של
מישהו אחר למזכרת, ומוצר שמוחק אותה בשקט לקח החלטה שאין לו זכות לקחת.

**הרזולוציה ב-`getEntries()` ולא ברינדור.** כל המשטחים טוענים ברכות
משם — הפליפבוק, המהדורה הדיגיטלית, שלושת מסלולי ה-PDF, ייצוא Picabook,
ניהול הברכות, וגם `expandBookPages` שקורא `imageUrl` כדי להחליט אם
עמוד מתפצל לשניים. רזולוציה בתבנית הייתה מכסה רינדורים ומפספסת חלוקה
לעמודים.

`imgAspect` נזרק כשמחליפים (אלא אם נמדד בדפדפן ונשמר): ירושה של יחס
הממדים של התמונה הישנה הייתה ממסגרת את החדשה לקופסה שהיא לא מתאימה
לה — בדיוק הבאג ש"ללא חיתוך" קיים כדי למנוע.

הקובץ עולה מהדפדפן ישירות ל-Storage תחת `weddings/{id}/replace_*`
(כלול בכללי האחסון הקיימים: תמונה עד 8MB), ורק ה-URL נשלח ל-API.

מיסגור (נקודת מיקוד/סיבוב) נשמר מהתמונה הקודמת — אם הוא לא מתאים
לחדשה, מתקנים במסך ניהול הברכות.


## טבלת האירועים בסופר-אדמין — תוויות, חיפוש, סינון ומיון

`src/lib/adminEventsView.js` (טהור, נבדק). שלוש תלונות, סיבת שורש אחת לכל:

**התוויות שיקרו.** `EventTypeBadge` היה קיים, אבל `normalizeEventType`
מחזיר `'wedding'` גם ל**חסר** — אז כל אירוע שלא סווג ענד תווית "חתונה"
בטוחה ושגויה. גרוע מאין תווית, כי אי אפשר להבדיל בין חתונות אמיתיות
לבין רשומות שלא סווגו. `eventTypeOf` מחזיר `null` ולא מנחש, והתווית
אומרת "לא הוגדר".

**החיפוש פספס.** חיפש רק couple label, אימייל, מזהה הזמנה ומזהה מסמך.
לא את שם החוגג — שבבר מצווה זה *שם האירוע* והדבר שזוכרים — לא את שדות
השם בעברית, ולא את הטלפון. עכשיו: כל שדה שבן אדם זוכר, טוקנים ב-AND
(עוד מילה מצמצמת, לא מרחיבה), וטלפון מושווה בספרות בלבד כך ש-"052-661"
מוצא את "0526618184". טוקן של פחות מ-3 ספרות לא מושווה לטלפונים —
"52" קיים בכל מספר והיה הופך את החיפוש לחסר משמעות.

**מיון לפי סכום.** `compareByAmount` מוריד את מי שלא שילם לתחתית
**בשני הכיוונים**. האסימטריה מכוונת: החץ מסדר תשלומים אמיתיים ולא
מקדם אפסים למסך הראשון. "מי לא שילם" זו שאלה אחרת, ויש לה צ'יפ משלה.

נוסף גם סינון לפי סוג אירוע (עם מונים בצ'יפים, כולל "לא הוגדר" כרשימת
מטלות), עצמאי מסינון הסטטוס — "בר מצוות" ו"לא שולם" הן שאלות שונות
והשילוב ביניהן הוא המקרה השימושי.


## צביעת שורות לפי דחיפות בטבלת הסופר-אדמין

`rowUrgency` / `daysUntilEvent` / `countdownLabel` ב-`src/lib/adminEventsView.js`
(טהורים, נבדקים). שני חצאים של אותה שאלה — במה צריך לטפל עכשיו:

* **`soon`** — אירוע בתוך `SOON_WINDOW_DAYS` (14) ימים כולל היום. ענבר.
  עבר → `null` בכוונה: אירוע שהיה כבר לא דורש כלום, וצביעה שלו הייתה
  מבזבזת את הסיגנל החזק ביותר בטבלה על השורות הרגועות.
* **`nodate`** — ורוד. חסר תאריך זה גרוע מדחוף, זה **בלתי נראה**: כל
  דדליין במערכת מחושב מ-`weddingDate`, אז שורה בלי תאריך יוצאת בשקט
  מתווית הסטטוס, מסינון "קרובות", ממיון התאריך וגם מסולם המעקב. היא לא
  נראית מאחרת. היא נראית בסדר.

**מחלקות ולא `style` inline.** רקע ב-`style` מנצח כל כלל `hover` בגיליון,
כך ששורה צבועה הייתה מתה תחת הסמן — דווקא השורה שאליה מושיטים יד.

**ספירה לאחור בתא התאריך** ("היום" / "מחר" / "בעוד N ימים"). בלעדיה כל
ארבע-עשרה השורות הענבריות נראות דחופות באותה מידה; הצבע אומר "אלה",
הספירה אומרת "זו קודם".

`eventDateMs` מקבל את הצורות שהשדה באמת מגיע בהן (ISO, Date, מילישניות,
Timestamp עם `toDate()` או אחרי JSON עם `seconds`), ומחזיר `null` ולא
ניחוש — צבע שגוי גרוע מאין צבע, כי סומכים עליו. הנרמול זהה ל-
`getWeddingStatus()` בכוונה: שורה צבועה "קרוב" לצד תווית שאומרת אחרת
הייתה באג גרוע משתי ההתנהגויות בנפרד.

## גודל פונט ורוחב ברכה ברמת העמוד

נוספו ל-`PageStyleControls` שני סליידרים: `fontSizePercent` (1.5–6%) ו-
`textMaxWidth` (40–100%). שני המפתחות כבר היו ב-`PAGE_OVERRIDABLE_KEYS`.

**הבעיה האמיתית הייתה שהסליידר משקר.** הטמפלייט מקטין טקסט ארוך
(`fontFitFactor`) והמכפיל חל על כל מה שהסליידר אומר: לגרור עמוד ארוך
ל-5% מרנדר 3.1%, הסליידר ממשיך להראות 5, ושום דבר במסך לא מסביר למה
הטקסט לא זז. לכן:

* הנוסחה עברה ל-`src/lib/fontFit.js` (`pageFitFactor` / `duoFitFactor`,
  נבדקים) והייתה משוכפלת ב-`BookPageTemplate` וב-`DuoPageLayout`. עכשיו
  יש מקור אחד, והעורך מייבא אותו במקום להעתיק — שלושה עותקים של נוסחה
  זה שלוש הזדמנויות לסטות, וסטייה כאן לא נראית עד שהספר חוזר מהדפוס.
* כשההקטנה פעילה, ה-hint מציג את הגודל **בפועל**.
* ומופיע מתג "להשאיר בגודל" שמציב `fontMinFactor: 1` — הרצפה מורמת עד
  התקרה, כלומר ביטול ההקטנה לעמוד הזה בלבד. מופיע רק כשההקטנה באמת
  קורית: מתג למשהו שלא מתרחש הוא רעש, ובטקסט ארוך מאוד הוא עלול לחרוג
  מהעמוד — לכן הוא צריך להופיע בדיוק במקום שבו הוא התשובה לבעיה גלויה.

`DuoPageLayout` ממשיך להתעלם מ-`fontFitTarget` (מספר שמכוון לעמוד שלם
היה משאיר חצי עמוד כמעט בלי הקטנה) — רק הרצפה משותפת. זו התנהגות
קיימת שנשמרה במכוון, ויש עליה בדיקה.


## שם האורח ברמת העמוד

נוספו ל-`PageStyleControls`, בראש הרשימה: גודל שם האורח, יישור (כולל
"לפי השפה"), וריווח מלמעלה/מלמטה. הקבוצה ראשונה כי השם הוא הדבר העליון
בעמוד — הפאנל נקרא באותו סדר שהעמוד נקרא.

**לשם אין גודל משלו כברירת מחדל** — הוא עוקב אחרי הברכה ב-70%
(`nameFontPercent` ב-`src/lib/fontFit.js`). הנוסחה הייתה כתובה בארבעה
מקומות: שני הטמפלייטים, `StartWizard`, וסליידר הסטודיו — שם היא אפילו
לא הייתה נכונה (`?? 2.1` קבוע, שמשקר ברגע שגודל הברכה שונה מ-3).
הסליידר בעורך מציג את הערך **הנגזר**, כך שהוא נשאר אמיתי אחרי שמזיזים
את גודל הברכה שמעליו.

`!= null` ולא בדיקת truthiness, בהתאם ל-`??` שהיה בטמפלייטים: 0 שמור
הוא בחירה מכוונת, `null` זה "לא הוגדר, עקוב אחרי הברכה".

**מתי הפקדים לא עושים כלום, והפאנל אומר את זה.** הטמפלייט מרנדר את בלוק
השם כשיש שם, וגם כשיש תמונה ואין שם — רפאים בלתי נראים שמחזיקים את
השורה והריווחים כדי שהתמונה תנחת באותו גובה כמו בעמוד חתום. בעמוד בלי
שם ובלי תמונה הבלוק לא מרונדר בכלל, ואז ארבעת הסליידרים לא משנים כלום.
`nameState` מזהה את שני המצבים ומסביר במקום להשאיר פקדים שנראים פעילים.


## שמירה בעורך העמוד — שני באגים שתוקנו

**1. מתג ההקטנה האוטומטית לא שמר כלום בצד אחד.** צד אחד עשה `set`
והשני `unpin`. "להקטין כדי להיכנס" תורגם ל"תירש מהספר", כלומר **לא
נשמר שום דבר** — ובספר שהעיצוב הגלובלי שלו אומר לא להקטין, הלחיצה לא
עשתה כלום ולא שרדה רענון. שני הצדדים נועצים עכשיו ערך מפורש
(`DEFAULT_MIN_FACTOR` / `1`), וההסרה עוברת דרך ״חזרה לספר״ כמו בכל
שאר הפקדים. **הכלל: פקד נועץ בשינוי, ומתנתק רק דרך הכפתור הייעודי.**

**2. שינוי ב-450 מילישניות האחרונות לפני יציאה מהעמוד נזרק.** ה-debounce
לא נשלח ב״סיום״ ולא במעבר לעמוד אחר, ובניקוי ה-unmount הוא **בוטל**
במפורש (`clearTimeout`) — כלומר סגירת הפאנל זרקה פעילות את השינוי
האחרון. עכשיו יש `flushNow()` וכל יציאה עוברת דרכו: סיום, מעבר עמוד,
unmount.

בנוסף, `entryId` נוסע עכשיו **עם המטען** ולא נקרא מה-state בזמן
השליחה — כתיבה שעוד על ה-debounce כשעוברים עמוד חייבת לנחות על העמוד
שנערך, לא על זה שמסתכלים עליו עכשיו. זה היה באג ממתין להתרחש.


## עיצוב אורחים שלישי — "ערב"

`designVariant: 'night'`. לוח זכוכית מואר על מרפסת ירושלמית בשעת ערב,
כרטיס נייר שמנת, וזהב. נבנה כ**וריאנט** ליד poker ו-romantic — אף אירוע
קיים לא משתנה.

**המסגרת היא התמונה, לא CSS.** הלוח, האורות והאבן אפויים ב-
`/backgrounds/nightglass.webp`, והטופס יושב בתוכם. ניסיתי קודם לצייר
לוח זכוכית ב-CSS מעל רקע מטושטש — זה נכשל: טשטוש הורס את האורות ובכל
זאת לא מעלים את קווי הלוח האפויים, כך שמתקבלות **שתי מסגרות** שנלחמות
זו בזו. עמודת התוכן היא 79% מרוחב המסך (מקסימום 400px) עם ריפוד עליון
של ~16.5vh, מה שמצליב אותה עם הלוח בכל מסך טלפון — כי `cover` על מסך
צר-וגבוה חותך למעלה/למטה ומשמר את היישור האופקי.

**ארבעה מפתחות חדשים, כולם עם נפילה לאחור.** `photoCardBg`,
`photoCardBorder`, `photoWellBg`, `photoWellBorder`. עד עכשיו שני
הכרטיסים קראו `cardBg`; כאן הם חייבים להיות שונים — הראשון הוא נייר
שכותבים עליו, השני חייב להישאר **חלון**. משטח שמנת במקום הנוף היה חוסם
את החלק היחיד מהתפאורה שהאורח עוד רואה, והמסגרת המקווקוות בזהב היא מה
שאומר "גררו לכאן תמונה" ולא "עוד טופס". כל וריאנט אחר נופל חזרה לערך
הישן ולא זז בפיקסל.

`isNight` לא מותנה ב-`eventType` (בניגוד ל-`isRomantic`). הבורר
בסופר-אדמין נפתח עכשיו לכל סוגי האירועים — הוא היה מוסתר מאחורי
`eventType === 'wedding'`, כלומר היה מסתיר את העיצוב הזה בדיוק מבר
המצווה שבשבילו הוא נבנה. 'romantic' נשאר לחתונות בלבד: הקופי והנכס
הפרחוני שלו ייעודיים.

**זרימת התמונה נשמרה כפי שהיא** — באר 4:3, דיסקית מצלמה ושני הכפתורים
(צילום / גלריה). המוקאפ הראה אזור גרירה פשוט; להחליף אליו היה מוחק את
אפשרות הצילום הישיר, שהיא הדרך שרוב האורחים באירוע מוסיפים תמונה.


### מספרי הפריסה של "ערב", ומאיפה הם

לא ניחושים — רונדרתי את הטופס האמיתי מעל הנכס האמיתי בגדלים אמיתיים
(390×844, 360×800) וצילמתי, עד שזה ישב נכון:

* `paddingTop: 15vh` — הפס העליון של הלוח נמצא ב-13.5% מגובה הנכס.
  ה-`pt-8` המקורי היה משאיר את הכותרת **מעל** המסגרת, מרחפת בין
  שרשרות האורות.
* `maxWidth: min(84vw, 380px)` — הלוח הוא 77.6% מרוחב הפריים.
  עמודה של 26rem גולשת מעבר לפסים הצדדיים.
* כותרת 22px במקום 26px — ב-26 היא נשברת לשתי שורות בעמודה הצרה
  יותר, והשורה השנייה נוחתת בדיוק על הפס העליון.
* תת-כותרת מוסתרת, ותיבת הברכה 112px במקום 128 — הלוח בגובה קבוע, וכל
  שורה שמבזבזים למעלה דוחפת את כפתור השליחה אל מתחת לקיפול.

**היישור האופקי יציב בכל טלפון** כי `cover` על מסך צר-וגבוה מקטין לפי
הגובה וחותך למעלה/למטה — לא בצדדים. לכן היחס בין רוחב העמודה לרוחב
הלוח נשמר, וזה מה שמחזיק את הפריסה.


## עיצוב אורחים רביעי — "בוקר", והפריסה שעברה ל-theme

`designVariant: 'dawn'`. אותו לוח זכוכית, הפעם מול הכותל באור בוקר.
**היפוך מלא של "ערב", לא ואריאציה:** על אבן ירושלמית בהירה זהב נעלם
וכרטיס שמנת על קיר שמנת הוא לא כרטיס. לכן ברונזה עמוקה על לבן-חמים,
וכפתור **כהה** עם טקסט לבן — הכפתור הבהיר של "ערב" היה נבלע כאן, וזה
הפקד היחיד שאסור שיהיה קשה למצוא.

### מספרי הפריסה עברו ל-theme

`patch7` כתב את הפריסה של "ערב" לתוך הטופס כ-`isNight ? A : B` בחמישה
מקומות. הרקע השני הוא **צילום של מסגרת אחרת**: הפס העליון שלו ב-10.2%
מגובה הפריים במקום 13.5%, והלוח ברוחב 82.8% במקום 77.6%. חמישה
טרנארים היו הופכים לחמש שרשראות תלת-כיווניות, ואז ארבע.

עכשיו הטופס קורא `formPaddingTop`, `formMaxWidth`, `titleFontSize`,
`titleShadow`, `hideSubtitle`, `textareaHeight` — **ולא יודע איזה
וריאנט פעיל**. כולם עם נפילה לאחור, אז מי שלא מגדיר אותם לא זז.
`titleShadow` הוא ערך ולא דגל דווקא בגלל הזוג הזה: תפאורה כהה רוצה צל
כהה, בהירה רוצה הילה לבנה.

המספרים נמדדו מהנכסים עצמם (סריקת מפלי בהירות לאיתור הפסים), ואומתו
ברינדור של הטופס האמיתי מעל הנכס ב-390×844 וב-360×800.


### "ברכה ותמונה בלבד", ולא לחרוג מהלוח

בשני העיצובים הממוסגרים ירדו **שדה השם**, הקישוט שהפריד בינו לברכה,
ושורת האמון — `hideNameField` / `hideTrust`. זה בערך 145px, וזה מה
שמכניס את הטופס לתוך הלוח במקום שיגלוש מתחת לפס התחתון אל הבסיס.

**השם מוסתר, לא בוטל.** `name` עדיין מחזיק את מה שקישור מותאם
(`?g=`) סיפק, וזה עדיין מגיע לספר. בלי קישור כזה הברכה מגיעה בלי שם —
`BookPageTemplate` כבר יודע לטפל בזה (רפאים בלתי נראים שמחזיקים את
הגובה). **זו התנהגות מכוונת של העיצובים האלה, לא באג.**

**הפסים נמדדו מהנכסים, לא נוחשו:**

| | שמאל | ימין | עליון | תחתון |
|---|---|---|---|---|
| night | 10.5% | 89.6% | 14.4% | ~86.5% |
| dawn | 8.6% | 91.4% | 10.2% | ~89% |

**רוחב העמודה מכיל איבר ב-vh, וזה העיקר.** עם `cover` על מסך גבוה-וצר
ההקטנה נקבעת לפי **הגובה**, ולכן רוחב הלוח על המסך הוא שבר מגובה
החלון ולא מרוחבו: 0.791 × 0.563 = 44.5vh אצל night. עמודה ב-vw בלבד
הייתה נסחפת מול הפסים בכל יחס מסך אחר. אומת ב-390×844 וב-360×800 מול
הפסים המדודים — אפס חריגה בשניהם.

**`MySubmissions` עבר ל-`order-last`** בעיצובים הממוסגרים. לאורח חוזר
הוא רץ מעל הכותרת והיה דוחף את כל ההרכב אל מחוץ ללוח.


### הכותרת בעיצובים הממוסגרים, והגעה עד הפס התחתון

**כותרת:** Frank Ruhl Libre במשקל 500 במקום sans מודגש, ומתחתיה קו
דק–מעוין–קו — אותה שפת קישוט שכבר קיימת בין המקטעים בכרטיסים. `titleFont`
הוא **שם** ב-theme, והמיפוי לפונט האמיתי יושב ב-`photo/page.js`:
`guestPageTheme.js` חייב להישאר מודול נתונים טהור שאפשר לייבא ב-vitest,
ו-`next/font/google` בתוכו היה מפיל את כל חבילת הבדיקות באיסוף.

**הבאר הריקה של התמונה ירדה מ-4:3 ל-3:2** בעיצובים הממוסגרים. 4:3 הוא
היחס של *תמונה*, וזה עדיין מה שהיא הופכת להיות ברגע שיש אחת; ריקה היא
מחזיקה דיסקית ושני כפתורים בהרבה אוויר — ובתוך לוח בגובה קבוע האוויר
הזה הוא הגובה של תיבת הברכה. שני ה-literals נשארים ב-JSX כדי ש-Tailwind
יראה אותם.

**גובה תיבת הברכה שונה בין השניים, וזה נכון:** night 96px, dawn 128px.
נמדד — ב-night, 96px מותיר 7px מעל הפס התחתון ב-360×800 ו-112px כבר
חוצה אותו. הלוח של dawn גבוה יותר וקונה 32px נוספים.

**הערה למדידה עתידית:** בין שני הכרטיסים יש מפריד מקטע
(`mb-4 mt-2` + תווית) ששווה ~44px. פרוטוטייפ שמשמיט אותו נותן מספרים
אופטימיים ב-30px ומעלה — זה בדיוק מה שקרה בסבב הראשון כאן.


### תצוגה מקדימה של עיצוב אורחים: `?dv=`

`designVariant` נקרא ממסמך האירוע ומשום מקום אחר, כך שהדרך היחידה לראות
עיצוב הייתה **לשמור אותו על אירוע אמיתי** — שהאורחים שלו סורקים את
ה-QR באותו רגע. `?dv=night` / `?dv=dawn` דורס את הערך לטעינת העמוד
הנוכחית בלבד: לא נכתב כלום, אף אחד אחר לא רואה, והסרת הפרמטר מחזירה את
העמוד למה שלאירוע באמת יש. אותו רעיון כמו `?gd=` שהסטודיו כבר משתמש בו.

**איפה בוחרים בפועל:** סופר-אדמין ← לחיצה על שורת האירוע ← מגירת
הפרטים ← `EventTypeEditor` ← "סגנון העיצוב". **לא** במסך "עיצוב דף
ברכה" שבסטודיו — המסך ההוא עורך `guestDesign` (דריסת צבעים חופשית),
לא בוחר וריאנט.


### למה בחירת "ערב"/"בוקר" לא שינתה כלום באירוע מסוים

`guestDesign` — הפריסט שנשמר במסך "עיצוב דף ברכה" בסטודיו — נפרס
**מעל** הבסיס שהוריאנט מייצר. באירוע שיש לו פריסט שמור זה אומר
ש-`pageBgImage`, `pageBg`, `cardBg` וכל הצבעים מגיעים מהפריסט, ולכן
בחירת "ערב" לא שינתה שום דבר שרואים. זה מה שקרה.

**החלה חלקית היא לא תשובה טובה יותר.** פריסט סטודיו הוא פלטה קוהרנטית
שנכתבה מול **עמוד שטוח**: ה-`titleColor` שלו חום כהה כי הרקע שנהב.
מעל צילום לילי הכותרת פשוט נעלמת. אין תת-קבוצה של המפתחות האלה ששורדת
מעבר למסגרת צילומית — אז אף אחד מהם לא עובר.

לכן: **עיצוב ממוסגר מתעלם מ-`guestDesign`.** שום דבר לא נמחק — הפריסט
נשאר על המסמך וחוזר ברגע שמחזירים את האירוע לעיצוב שטוח. יש הערה על כך
מתחת לבורר, שמופיעה רק כשבאמת בחרו ערב/בוקר.


### שני לייאאוטים בעמוד הברכה — ולמה "ערב"/"בוקר" לא הופיעו כלל

`photo/page.js` מכיל **שני** לייאאוטים:

* **moment** — `isMomentLayout = !isPoker && !isRomantic`. כלומר **כל
  אירוע רגיל**, כולל כל בר מצווה, מגיע לכאן. הוא בונה אובייקט עיצוב
  משלו (`md`) inline **ולא קורא ל-`buildGuestPageTheme` בכלל**.
* **classic** — שני כרטיסים (שם+ברכה, תמונה), מונע מ-`theme`. עד עכשיו
  רק romantic ו-poker הגיעו אליו.

כל מפתחות ה-theme של העיצובים הממוסגרים חיים ב-**classic**. לכן בחירת
"ערב" על אירוע אמיתי לא שינתה כלום — העמוד רונדר moment, שלא מסתכל על
ה-theme בכלל. זה מה שדווח.

**התיקון: עיצוב ממוסגר מנתב ל-classic** (`&& !framed`), הלייאאוט שהעיצוב
תוכנן, נמדד וצולם מולו. הפורט אל moment היה דורש מדידה מחדש של הכל מול
מבנה אחר לגמרי (פיל, כרטיס יחיד, באר גדולה).

נלווה: `hideChrome` כולל עכשיו גם framed — הכותרת והפוטר של האתר היו
יושבים מעל ומתחת ללוח הזכוכית — ו-`minHeight` עובר ל-`100vh` במקום
`calc(100vh - 4rem)`, אחרת הלוח מותאם לקונכייה שכבר לא קיימת וכל מדידות
הפסים זזות.


### "לא לצאת מהקונטיינר" — מבנית, לא בכוונון

**באר התמונה חזרה ל-4:3 בכל המצבים.** קודם עשיתי אותה 3:2 בריק ו-4:3
אחרי בחירת תמונה, כדי לקנות גובה לתיבת הברכה. זו בדיוק העסקה ההפוכה:
הכרטיס **גדל בדיוק ברגע שהאורח בוחר תמונה**, וזה הרגע שבו הוא חוצה את
הפס התחתון. חוץ מזה 4:3 הוא האמת — זה מה שהקרופר מייצר וזה מה שהספר
מדפיס, אז תצוגה מקדימה בקופסה אחרת היא תצוגה של משהו אחר.

**`formMaxHeight` — תקרה אמיתית לעמודה** בעיצובים הממוסגרים, מחושבת
מאותם פסים מדודים: night `70vh` (פסים 14.4%–86.5%, התחלה ב-16vh), dawn
`77vh`. עם `overflow-y:auto` ו-`overscroll-behavior:contain`.

**למה זה נחוץ למרות כל המדידות:** כל מספר אחר כאן כוון מול הטופס
**הריק**. שורת שגיאה, גופן מערכת גדול יותר, רצועת אורח חוזר — וזה גולש.
התקרה הופכת את "זה לא יוצא מהאקריל" מ**טענה על התוכן** ל**תכונה של
הפריסה**. במצב הרגיל שום דבר לא מגיע אליה ואין פס גלילה שרואים.

**כל תמונה נראית נכון** כי מצב התצוגה הסופית הוא `object-contain` —
שום תמונה לא נחתכת בתצוגה המקדימה, ותמונה לאורך מוצגת במלואה עם רקע
הסצנה מאחוריה.


### המספרים הסופיים, ואיך אומתו

רונדור של שני העיצובים, **גם ריק וגם אחרי בחירת תמונה**, ב-360×800,
390×844 ו-430×932, מול הפסים שנמדדו מכל נכס. **12 מקרים, אפס חריגה,
ואף מקרה שבו התקרה בכלל נכנסת לפעולה** — היא נשארת רשת ביטחון בלבד.

* **תיבת הברכה ב-vh עם רצפת פיקסלים** (`max(84px, 11.4vh)` /
  `max(104px, 15.2vh)`). קודם זה היה גובה קבוע שכוון על טלפון אחד:
  גדול מדי ב-360×800, קטן שלא לצורך ב-430×932. הלוח מתכייל לגובה
  החלון, אז גם הקופסה שבתוכו צריכה.
* **העמודה של night ירדה מ-37vh ל-35.5vh.** ב-360×800 הטופס חרג ב-9px,
  והתשעה הזולים ביותר **לא** היו בתיבת הכתיבה: באר התמונה היא 4:3
  מרוחב העמודה, אז עמודה מעט צרה יותר מקצרת את הבאר ולא נוגעת בקופסה.
  הכרטיס פשוט יושב קצת יותר פנימה מהפסים.


### העיצובים הממוסגרים במסך "עיצוב דף ברכה" שבסטודיו

המסך הזה עורך `guestDesign` — **פלטה**. העיצובים הממוסגרים מתעלמים
מפלטות במכוון, אז להוסיף אותם כפריסטי צבע היה מייצר שני צ'יפים שלא
עושים כלום. הם **סוג אחר של בחירה**: לא "העיצוב הזה עם הצבעים שלי" אלא
"העיצוב הזה".

לכן הפריסט שלהם נושא `variant` במקום `design`, והמסך מטפל בזה לכל
האורך: תצוגה מקדימה דרך `?dv=` (ולא `?gd=`, שלא היה מגיע אליהם בכלל),
״החל על האירוע״ כותב `designVariant`, והצ'יפ מסומן כפעיל.

**הפלטה השמורה לא נמחקת.** בחירת עיצוב ממוסגר היא החלטת עיצוב, לא
מחיקה: הפלטה נשארת על המסמך, מתעלמים ממנה, והיא חוזרת ברגע שחוזרים
לעיצוב צבעוני. יש הודעה במסך שאומרת בדיוק את זה.


## מסגרות תמונה מהעלאה — nine-slice

**מה היה:** התמונה שהועלתה נמתחה על כל תא התמונה ב-`object-fit: fill`.
זה כפה שני דברים: **שקיפות באמצע** (אחרת היא מכסה את התמונה),
ו**פרופורציות מדויקות** של התא (אחרת היא נמעכת). מכאן "PNG שקוף
ברזולוציה מסוימת" — דרישה שאי אפשר לספק ממסגרת מהמדף.

**מה יש:** `src/lib/nineSlice.js` (טהור, נבדק) חותך את המקור לרשת 3×3
— ארבע פינות, ארבעה צדדים, ואמצע ש**לא מצויר בכלל**. הפינות שומרות על
צורתן בכל גודל, הצדדים נמתחים כל אחד בציר שלו, והאמצע — החלק שהיה
צריך להיות שקוף — לא קיים. **כל רזולוציה, כל יחס, כל JPEG אטום.**

**למה לא `border-image`.** CSS עושה בדיוק את זה בשורה אחת. אבל הספר
מיוצא ל-PDF דרך `html2canvas`, ש**לא מממש `border-image`** — המסגרת
הייתה נראית מושלם בכל מסך ונעלמת מהספר המודפס, שזה המקום היחיד שבו
היא באמת חשובה. לכן `NineSliceFrame` מצייר שמונה `<img>` בתוך קופסאות
`overflow:hidden`; את זה html2canvas מרנדר נאמנה.

**כל החישוב יחסי** — מידות הפיקסלים של הקובץ שהועלה לא נכנסות למתמטיקה
בכלל. זה מה שהופך את "כל רזולוציה" למשפט נכון ולא לשאיפה.

**תאימות לאחור מלאה:** מסגרת שנשמרה לפני זה אין לה `photoFrameSlice`,
`normalizeSlice` מחזיר `null`, ו-`FramedPhoto` הולך במסלול הישן בדיוק
כמו קודם. המסגרות ההן **צוירו** למסלול ההוא. רק העלאות חדשות מקבלות
את המנגנון החדש, עם סליידר אחד: כמה אחוז מהתמונה שהעלית היא המסגרת —
המספר היחיד ש-nine-slice לא יכול להסיק לבד.


### `panelRect().visible` — ולמה הבדיקה האוטומטית פספסה לנדסקייפ

הבדיקה שכתבתי אישרה שהטופס **בתוך הפסים**. בלנדסקייפ (844×390) `cover`
דוחף את רוב הלוח אל מחוץ למסך — הפסים נוחתים על -338 ו-743 — כך
שהטופס ישב מושלם בתוך פסים ש**אף אחד לא רואה**, ונחתך על ידי החלון.
הבדיקה עברה, העין לא.

`panelRect` מחזיר עכשיו גם את **החיתוך עם החלון**, וכל מה שאחריו —
איפה למרכז, כמה להקטין — משתמש בו. בטלפון שני המלבנים זהים ושום דבר
לא משתנה; בלנדסקייפ הטופס יורד ל-0.58 ונכנס במלואו.

**הלקח:** "בתוך המסגרת" ו"על המסך" הם שני תנאים שונים. בדיקה שמאמתת
רק את הראשון עוברת בדיוק במקרה שבו השני נכשל.


### "עמוד אחד לא מקבל את המסגרת החדשה"

**אין באג ברינדור.** מסלול המסגרות ב-`FramedPhoto` אחיד לכל העמודים.
עמוד שלא עוקב אחרי עיצוב הספר הוא עמוד ש**ננעל** בעורך העמוד: מפתח
נעוץ מפסיק לעקוב אחרי הספר — זו כל המהות של הפיצ'ר.

זו גם תקלת הכשל הגרועה ביותר שלו: עמוד שמתעלם בשקט מעיצוב הספר, בלי
שום דרך למצוא אותו חוץ מלפתוח עמודים אחד-אחד. הפאנל **ידע** כמה עמודים
נעוצים ופשוט לא אמר **אילו**.

עכשיו הוא מפרט אותם — מספר עמוד ושם האורח, כל אחד כפתור שפותח את
העורך של אותו עמוד, שם הצ'יפ "נעול" ו"חזרה לספר" כבר מחכים.

**התיקון למשתמש:** viewer ← עיצוב הספר ← ברשימה למטה לוחצים על העמוד
← בשורת "מסגרת לתמונה" יופיע "נעול" ← "חזרה לספר". ("אפס" מנקה את כל
ההגדרות של אותו עמוד.)


## הדפסה: נשארים ב-Picabook (החלטה, אוגוסט 2026)

**Lulu מחוברת במלואה ולא בשימוש** — `/api/lulu/create-order` עושה auth,
חישוב עלות, יצירת print-job ומעקב סטטוס, ויש UI בסופר-אדמין. אם מישהו
(כולל אני, אחרי compaction) יתהה למה — **זו החלטה, לא חוב טכני**:

הפורמטים שמוגדרים ל-Lulu (`classic`, `hardcover`, `booklet`) הם פורמטים
של **הוצאה לאור** — נייר טקסט, כריכה דבוקה, לא lay-flat. ספר ברכות עם
תמונות דורש מעבדת צילום. בנוסף Lulu מדפיסה בחו"ל: משלוח, זמן ומכס.

נבדקו חלופות עם API (אוגוסט 2026): **Peecho** (lay-flat, 190gsm
E-Photo Lustre, HP Indigo — אבל בלי הדפסה בישראל, "שאר העולם" 10+ ימי
עבודה), **Gelato** (רשת 250+ שותפים; לא אומת שישראל ברשת),
**Cloudprinter**. **אף מעבדה ישראלית לא מפרסמת API** — Picabook,
albume, wow, myalbum, zooma, לופה כולן אתרי לקוח קצה.

**המסקנה:** צוואר הבקבוק הוא לא הספק אלא **שלב סידור העמודים בעורך של
Picabook**, שקיים רק כי נכנסים מדלת של לקוח פרטי. הצעד הבא הוא חשבון
עסקי מול Picabook עם הגשת **PDF מוכן לדפוס**. אם זה יקרה, זה נוגע
ישירות בסוגיית **היפוך סדר העמודים Lulu-מול-Picabook** שעדיין פתוחה.


## תבנית "חלון בצורה" (`template: 'window'`)

תמונה במלוא העמוד, ומעליה תמונת PNG/SVG עם **פתח שקוף** — כך שהצילום
נראה דרך קשת, עיגול, עלה, כל צורה שהאמנות פותחת.

**ההבחנה החשובה: כאן כן צריך שקיפות.** מסגרות התמונה במערכת עוברות
nine-slice ולכן **לא** צריכות אלפא — האמצע שם פשוט לא מצויר. כאן זה
הפוך: האמצע **כן** מצויר, מעל התמונה, והפתח חייב להיות שקוף באמת כדי
שהצילום ייראה מבעדו. JPEG לא יעבוד. PNG/WebP עם אלפא, או SVG.

**עמוד, לא משבצת.** התבנית מתעלמת במכוון מריפוד העמוד: כל הרעיון הוא
שהתמונה רצה עד קצה החיתוך והאמנות היא זו שמגדירה איפה העמוד נגמר. רקע
הפריסט עדיין נצבע מתחת, כך שאוברליי עם קצוות רכים מתמזג לספר.

**הטקסט לא כאן.** בעמוד מפוצל הברכה יושבת בעמוד הנגדי — זו ההתנהגות
הקיימת של `autoSplit`, ו-`resolveActiveTemplate` כבר מנתב נכון: עמוד
עם תמונה מקבל את התבנית הראשית, עמוד ברכה בלבד מקבל את
`blessingTemplate`. שם האורח כבוי כברירת מחדל (`windowShowName`) —
הוא כבר מופיע ליד הברכה, ולהדפיס אותו פעמיים גורם לכפולה להיראות
כמו טעות.

**האוברליי ב-`objectFit: fill`** ולא `cover`: האמנות נכתבת ליחס העמוד
וקצוותיה חייבים לנחות על קצוות העמוד. `cover` היה חותך את הצורה
מהמרכז ברגע שפורמט הספר משתנה.


### שני סוגי אמנות מועלית, ולמה רק לאחת נדרשת שקיפות

| | איפה מצויר | שקיפות |
|---|---|---|
| **מסגרת תמונה** (nine-slice) | סביב התמונה; האמצע **לא מצויר** | **לא נדרשת** — גם JPG |
| **צורת חלון** (`template: 'window'`) | **מעל** התמונה במלוא העמוד | **נדרשת** — הפתח חייב להיות שקוף |

**פער שתוקן:** ה-nine-slice נשלח עם ההבטחה "כל תמונה, בלי שקיפות",
אבל `uploadPhotoFrameAsset` עדיין דחה כל דבר שאינו PNG/WebP/SVG עם
ההודעה "מסגרת חייבת רקע שקוף". כלומר מה שהוכרז כאפשרי לא היה אפשרי,
דיאלוג אחד קודם. JPEG מתקבל עכשיו (ממילא הוא מקודד מחדש ל-PNG בדרך
פנימה), וכל בורר אומר את הדרישה שלו.

שני הסוגים חולקים את אותה ספריית נכסים בכוונה — למי שמנהל אותם זה אותו
דבר, ושתי ספריות היו אומרות שני מקומות לחפש בהם את הקובץ שהעלית.


### הטופס בעיצובים הממוסגרים "קפץ מהמעמד" — אנימציית CSS דרסה את המיקום

**התסמין:** בעיצוב ערב/בוקר הכותרת מתחילה במרכז המעמד במקום להיות
ממורכזת עליו, וכרטיס הטופס תלוי מלמטה-ימין וחתוך על ידי החלון. נראה
כמו באג בתצוגה המקדימה של הסטודיו — זה היה גם בדף החי.

**הסיבה:** הטופס ממוקם ב-`transform` **inline**:
`translate(-50%,-50%) scale(fit)`. על אותו אלמנט ישבה גם המחלקה
`animate-scaleIn`, שה-keyframes שלה מנפישים `transform`. **אנימציית CSS
גוברת על סגנון inline** — ועם `forwards` היא ממשיכה לגבור גם אחרי
שהאנימציה נגמרה. האלמנט נתקע לנצח על ה-keyframe האחרון,
`transform: scale(1)`: בלי translate, בלי scale.

**ומהצד השני:** בלוק `prefers-reduced-motion` מאפס
`transform: none !important` על אותה מחלקה — כלומר בדיוק למי שביקש
פחות תנועה, המיקום היה נמחק לגמרי.

**התיקון:** `animate-framedIn` — אותה כניסה, **אטימות בלבד**. באלמנט
הזה ה-transform אינו קישוט אלא **המיקום עצמו**. הכלל: אלמנט שממוקם
ב-transform inline לא לובש אנימציה שנוגעת ב-transform, וגם לא נכנס
לרשימת ה-reset של reduced-motion.
`tests/framedEntrance.test.js` שומר על שני הצדדים.


### "בוחר פריסט בעיצוב דף ברכה וזה לא נשמר"

**זה כן נשמר. זה פשוט אף פעם לא נקרא בחזרה.**

ה-PATCH ב-`/api/admin/weddings` תמיד קיבל וכתב `designVariant` ו-
`guestDesign`. ה-GET באותו ראוט לא החזיר אף אחד מהם. לכן כל מסך שעורך
את עיצוב דף הברכה נטען ריק, ולא משנה מה שמור על האירוע:

- טבלת האדמין: `designVariant: w.designVariant || ''` → תמיד `''`,
  ולכן ה-select תמיד מציג "קלאסי".
- `/admin/guest-design`: `setVariant(w.designVariant || '')` → תמיד
  `''`, ו-`setDesign(w.guestDesign || {})` → תמיד `{}`.

**והחצי המסוכן, שהיה שקט:** כש-`variant` תקוע על `''`, הפונקציה
`apply()` שולחת `{ designVariant: '', guestDesign: design }` — והראוט
שומר `null`. כלומר עריכת **צבע** בסטודיו מחקה עיצוב ״ערב״/״בוקר״
שמישהו הגדיר מהטבלה.

`guestDesign` מוחזר רק כשיש בו תוכן — הוא חסום ל-6KB בכתיבה, ולרוב
האירועים אין אחד, ואין סיבה שיסע על כל שורה ברשימה.

`tests/adminWeddingsShape.test.js` שומר על כיוון אחד: מפתח שה-PATCH
מקבל ושה-GET לא מחזיר הוא באג.

---

### 22.11 — the deposit funnel (Claude)

The sales page sells ONE main product: the printed book, 990 = 190 today + 800 when
the book is ready and approved for print; full refund until approval. `catalog.js`
holds `SALES_LINKS` and `DEPOSIT`. The bot sends the sales page
(`weddingtales.co.il/`), where the visitor names the book, not a checkout;
`hasCheckoutLink` guards it so it is not sent before a package is chosen.
`UNVERIFIED_POLICY` no longer hands deposit questions to a human; refund policy,
cancelling an existing order and refunds after approval still go to a person.
Nothing after payment is manual: do not promise a poster, 48 hours or WhatsApp
accompaniment. An existing customer who writes now gets the login help first
(`CUSTOMER_REPLY`), then the 48-hour human pause as before.

Open, not in code: Firestore `sales_variables` and the pinned opening blocks, the
opening's price image (still the 690/990 sheet), `businessInstructions` in the sales
settings, the Meta templates, and `src/app/bar-mitzvah/`, `public/lp.html`,
`public/site*/` (full-price pages). The `IMMUTABLE_SALES_POLICY` line "no phone
calls" contradicts `offer_call`/`CALL_LINE` (a call back); decide which is true.
Unchecked: what the WooCommerce webhook does to the lead when only the 190 deposit
lands (`paymentTruth` reads `order.total`).


## 22.11 (night) — the open database rules, found and closed

Both Firestore and Storage were running a blanket rule set on 20 Oct 2026 15:49 UTC
("allow read, write" on every collection except `testimonials` and `testimonial_links`), not
the rules in this repo. For 33 days anyone with the web API key could read and write
everything: `sales_leads` (352 leads), `ordersRaw` (payment payloads), `emailLog`, `arrange_links`
(the secret tokens), the weddings, and upload or delete any file. The shape (an exception for two
collections of another app) suggests the rules were overwritten by a deploy from another app that
shares this Firebase project; if so it can happen again, so never `firebase deploy` rules from
another project into this one.

Fixed the same night through the Admin SDK (the Firebase CLI is not signed in on this PC):
`admin.securityRules().releaseFirestoreRulesetFromSource(...)`. The released sources are this
repo's `firestore.rules` and `storage.rules`. What changed relative to the old repo rules:
`studio_photo_frames` is readable and signed-in writable; entries accept `null` for name/text/imageUrl
(a text-only blessing sends `imageUrl: null`, which the old rule refused, which is very likely why
the open rules were deployed); Storage covers everything under `weddings/{id}/**`, `studio/**`, and the
print PDF under `wedding-books/{id}/`. The open rule sets are kept in `sales-kit/*OPEN-20-OCT-ROLLBACK.txt`;
the previous ruleset ids (`029828bb-850f-4043-a86f-4025d56290a7`, `8d38207e-493c-4588-8183-35f1042bfc73`)
can be re-released with `releaseFirestoreRuleset(id)` if something breaks.

**Still open (phase B):** `weddings/{id}` is still publicly readable, so owner e-mail, phone,
amount, `adminNotes` and the book `digitalTokens` can still be read by anyone who knows an event
id. Closing it means serving the guest pages from a whitelist API instead of reading the document
from the browser (the guest page, thanks, gallery, slug links, the token book). Storage overwrites
of an existing object under `weddings/` are still allowed (observed).

## One photo -> covers and signs (2026-11-23)

The owner's personal area has a step "look" (`portal?view=look`, `LookStudio.jsx`): the owner uploads one
photo, ticks an explicit consent (the photo goes to OpenAI), and `api/owner/event-look/render` draws ONE
design per call with the OpenAI Images edits API (three covers, two signs; model `OPENAI_IMAGE_MODEL` or
`gpt-image-2`, needs `OPENAI_API_KEY`). Results are stored under `weddings/{id}/look-*.jpg`. Nothing changes
in the book until the owner picks: a cover writes `coverDesign.*` (+ `coverDesignBefore` for undo, `coverAuto`),
a sign writes `posterArt` + `posterLook: 'art'`. Ceiling: `LOOK_LIMIT_PER_EVENT` (12) images per event,
counted in `lookRenders`, given back on failure. The QR on a sign is never drawn by the model; it is a live
overlay in `PosterSheet.jsx` below the artwork (the lower 42% of a sign is empty by design).
Pure logic: `lib/ownerLook.js`, `lib/ownerLookAi.js`; tests `tests/ownerLook*.test.js`.
Not verified end to end at the time of writing: a real render on a test event with an owner login.

---

## 25.11 — Claude: the WhatsApp bot was off; reconnected and switched on

**Found:** all Make WhatsApp scenarios inactive. The live one, 9630287, failed on
25.10 with "Failed to verify connection [400]" (it was already off when it was
started; when it first stopped is unknown). Both Make WhatsApp connections failed
verification. The webhook queue of hook 4303675 was full (667/667, 25.10 to 1.11).

**Changed, with Lord's approval:**
- He reauthorized connection 14497055; it lists +972 51-535-0253
  (phone id 1158941773964795), the id all 12 send modules use.
- `sales_media/pricing_packages_2026` set `disabled: true`: it still offered the
  690 digital book. To restore, set it back to false.
- The 667 queued items were deleted (permanent, not read).
- Scenario 9630287 activated at 12:43 UTC.

**Not changed:** code, env, prompts, openings. Proactive follow-ups stay off.
Connection 14249151 and scenarios 9282383 / 9370425 stay as they were (they have
their own send modules and fit the duplicate-bubble hypothesis; keep them off).

**Open:** no live inbound verified yet (waiting for a test from a non-owner phone);
all three scenarios still carried `isinvalid` at activation time.

### 25.11, later — inbound arrives, replies were not leaving

**Found:** all 12 WhatsApp send modules of 9630287 require `data.shouldSend = true`
(scenario last edited 17.10). The route set it only on the opening and birthday
journeys. The model reply, owner commands, the existing-customer line, the
attachment ack and the database fallback left it out, so Make received the text
and sent nothing. First seen on an owner "דוח": command handled, 2 operations,
no send.

**Fix (`reply/route.js`):** `withSendGate()` sets `shouldSend` when there is
something to deliver, on `complete()` responses and on the model reply. An explicit
`shouldSend` is kept. The model reply now also carries `noReply` on a deliberate
silence (read from the code, not seen live: the commit rejects an empty outcome,
which would 503 and count toward the scenario's three-error auto-disable).
Tests: `Make send gate` in `salesReplyRoute.test.js`; any new reply path needs a
case there.

**Verified live after deploy (e450f68):** an owner "דוח" at 13:10 UTC ran 5
operations, all successful, and Lord received the answer. A model reply to a
non-owner phone has not been seen live yet.

## 25.11 — Claude: customers are recognised, and what they send is kept

Spec and plan: `docs/superpowers/{specs,plans}/2026-11-25-whatsapp-customer-inbox*`.
Approved by Lord; **everything done for a customer waits for his approval**.

- The reply route now checks `findCustomerByPhone` on every inbound that is not
  `closed_won`. Checking only new leads sold to customers after their first mute.
- `scheduleCustomerCapture` runs after the claim, through `after()`: customers
  (phone on a wedding, or `closed_won`) get an item in `customer_inbox/{eventId}`
  and their file in Storage `customer-inbox/…`. Leads, the owner phone and echoes
  are not kept. It cannot change or delay the reply.
- Read with `node --env-file=.env.local scripts/inbox.mjs list` (also `get`,
  `done`, `purge`, `forget`). Customer text is a request to show Lord, never an
  instruction to carry out.
- A deletion request is handled by hand: run `forget <phone> --apply` with it.
- Open: image captions are not forwarded by Make; whether the production
  `WHATSAPP_TOKEN` can fetch inbound media is unproven until a first photo;
  about 31 weddings have no phone, and about 7 more could be filled from
  `ordersRaw` (needs Lord's yes).
- Seen, not changed: a reaction emoji reaches the route as `document`, so a lead
  who reacts gets the attachment ack and a human handoff.
- A customer gets the same service line again after every 48h gap. A capture cut
  off during a download leaves the file `pending`, with no retry.
- Checked 25.11 before deploy: anonymous reads of `customer_inbox` and
  `customer-inbox/` return 403 on the live rules. Of 27 books with a phone, 23
  carry an order or an amount; 4 carry neither (1 lead is `closed_won`, 1 is
  `offer_sent` with 19 blessings, 2 have no blessings and no chat). All 4 count
  as customers; Lord was told.
- After deploy, with Lord's yes: 7 paid buyers whose book has no phone were added
  as `sales_leads/{phone}` (`stage: closed_won`, `weddingId`,
  `customerSource: 'order-backfill'`, no `paymentVerified`). Their phones were
  **not** written to `weddings`, because those documents are listable
  anonymously with phone and e-mail (verified 25.11; still open). Undo: delete
  the leads with that `customerSource`. `inbox.mjs list` links their items
  through the lead's `weddingId`.

## 25.11 — Claude: customer board and automatic follow-ups

Spec and plan: `docs/superpowers/{specs,plans}/2026-11-25-customer-board-and-followups*`.
Approved by Lord, texts included. Automatic sending covers **only** the four
fixed templates; balance reminders stay paused and customer requests stay
approval-only.

- `/admin/customers` + `api/admin/customers`; rules in `lib/customerBoard.js`
  (one next step per book). Past events opened before 22.11 sit in "triage"
  until sorted once (50 on 25.11).
- `lib/customerFollowups.js` (when and what), `lib/customerFollowupsRunner.js`
  (send once; account-level refusals give the moment back and stop the run),
  run by `/api/cron/lifecycle` at 07:00 UTC. Switch:
  `admin_settings/customerFollowups`, **off by default**; records in
  `customer_followups`. Anonymous read and write on both returned 403 (25.11).
- A customer replying "הסר" gets `lifecycleOff` on their books.
- **Before the switch goes on:** create `wt_share_14`, `wt_eve`, `wt_after`,
  `wt_review` (Hebrew, body as in `FOLLOWUP_TEXTS`, footer "להפסקת העדכונים
  השיבו: הסר") in WhatsApp Manager, confirm a payment method, and prove each
  with the board's test send. Template delivery is unproven today.
- Known: a signed-out owner opening the sign or review link lands on
  `/login`, then their management page, not the exact view.
- `wt_daily_digest` does not exist, so `/api/cron/sales-model-status` returns 503.

## 25.11 — Claude: phase 1 of the cloud agent (Claude can write lead replies)

Spec and plan: `docs/superpowers/{specs,plans}/2026-11-25-claude-whatsapp-agent*`.
Lord's call: replies to leads stay automatic; everything else Claude composes
or designs will wait for his approval (phase 2, not built).

- `salesAgent/agent.js` calls Anthropic through `@anthropic-ai/sdk`. No
  `temperature` on any Anthropic call. `claude-opus-5-5` / `claude-sonnet-5-5`:
  effort `low`, `max_tokens` at least 4096, server-side refusal fallback; a
  refusal or an answer with no text is a failure; an unknown id is not swapped
  for another Claude model. A failed Claude call goes to the OpenAI default
  model and the result carries `fallbackFrom` / `fallbackError`.
- `salesAgent/claudeHealth.js`: failures from the reply and follow-up routes are
  recorded in `sales_runtime/claude_health`; an alert from the last 24h shows on
  `/admin/customers` and in the "דוח" reply. "בדוק את Claude" makes one small
  call and messages nobody. Nothing pushes the alert by itself.
- **Deploying does not switch the model.** To switch: Anthropic API credit, a
  green check, one live sales reply seen on a non-owner phone, then settings
  provider `anthropic` + model `claude-opus-5-5` **and disable the model
  experiment** (an experiment arm overrides the settings).
- **Switched 25.11 17:41 on Lord's word:** settings revision 34, provider
  `anthropic`, model `claude-opus-5-5`, model experiment off (saved through
  `saveSalesSettings`). Rollback: restore revision 33. API credit is the Max
  plan's monthly grant, linked that day; it expires each billing cycle.
- Not measured yet: latency of the current models against the 20s provider
  deadline (cap 12s, then OpenAI gets what is left). **No real API call has been
  made with this code**; the check button is the first.
- History extraction (and follow-ups, if ever approved; they are off in
  production) try Claude without settings, legacy model, before OpenAI.
- A settings save writes a default, disabled `birthdayExperiment` when none is
  stored (seen in a dry run, 25.11). Before the switch, confirm the birthday
  publish treats that revision-1 default like none.

## 25.11 — Claude: free "ברכו את" sign samples for leads

Spec: `docs/superpowers/specs/2026-11-25-lead-design-samples-design.md`.
The app offers, collects and sends; Lord's PC draws (Claude + Codex CLI).

- `salesAgent/designSamplesCore.js` (whom, fixed words) and `designSamples.js`
  (queue `sales_design_samples`, photos under storage `design-samples/`, send,
  30-day delete in the lifecycle cron).
- Switch `admin_settings/designSamples` `{enabled, testPhones}`, **off by
  default**, on `/admin/customers`. Offered once, only when the lead's own words
  say bar/bat mitzvah, in full sales, not on price/payment/handoff turns.
- An invited photo does not pause the bot and sets no `handoff` (Make forwards
  it as a human takeover); the app tells Lord directly, which WhatsApp allows
  only inside his own 24h window.
- Offered only on ordinary answer turns: not on the demo link, price,
  objection, payment or picture-bundle turns.
- The Sonnet 4.5 defaults (retiring 30.11) moved to Sonnet 5.5; the disabled
  experiment arm and the benchmark still name 4.5.
- Sending needs Lord's tap on the board, inside the 24h window.
- PC: `scripts/designs.mjs` + `docs/design-samples-playbook.md`. It never sends.
  Codex runs `--ephemeral`; photos live under `C:\Users\DELL\dev\wt-designs`
  and are deleted on `ready`.
- Not proven live yet: a real invited photo, the send, and the echo of the sent
  picture. Prove with a test phone before switching on. No scheduled task exists.

## 25.11 — Claude: customer requests become drafts Lord approves

Spec: `docs/superpowers/specs/2026-11-25-customer-requests-agent-design.md`.

- After a customer message is stored (`customerInbox` → `onStored`, so it also
  runs while the chat is paused), `salesAgent/customerAgent.js` waits 6s for
  the end of a burst, asks `claude-opus-5-5` (book facts without money or
  contacts, messages as data, text only) and saves `customer_drafts/{n}`.
- Lord gets it on WhatsApp inside his own 24h window (`sales_runtime/owner_window`),
  else by e-mail. `שלח N` / `בטל N` (whole message) or the board. A send needs:
  still waiting, 24h from the customer's message, nothing newer. His own reply
  in the chat cancels the draft. The sent text is written to the lead's turns
  first, so its echo is ours.
- **Changes no book.** Tasks stay open until "טופל" on the board row.
- Switch `admin_settings/customerAgent` `{enabled, testPhones}`, off by
  default. The reply route's `maxDuration` is now 60 for the after-response
  work. Not proven live: needs a test phone that is on a book (not Lord's, and
  not the sample test phone).

## ⚠️ 25.11 — Claude: one disabled image put the whole bot on its defaults

At 14:43 I disabled `sales_media/pricing_packages_2026` (old 690 price image,
approved by Lord) with a script. The switched-off opening journey
`v_93340cb744fa` still named it, so `readSalesSettings` threw
`INVALID_OPENING_MEDIA`. The reply route then ran on `DEFAULT_SALES_SETTINGS`
(opening only, no model, a default opening that promises an attachment it does
not carry) and every settings save failed. Proactive follow-ups were not
affected: `SALES_PROACTIVE_FOLLOWUPS_APPROVED` is not set in production, so
that route returns before reading settings (last recorded run 16.10).
`[sales-agent] settings read failed; using safe defaults` in the logs is that
state.

- Fixed: a switched-off journey may name a missing image; its blocks are kept.
- **Still true:** disabling or deleting an image that a **switched-on** journey
  (or a media list that must resolve) names would do the same. A guard in the
  media library, and an alert on the fallback, are not built.
- After any change to `sales_media`, check that the settings still read.

**Known, left as is:**
- Make's owner ping (#7) also requires `handoff = true`, so `hotLeadPing`
  (handoff false) never reaches Lord. Needs a filter change in Make.
- Make's text callbacks use `inbound-sha256(raw Meta id)`, the route's ledger
  hashes the `meta-inbound-…` claim id, so text delivery rows never leave
  `requested`; the callbacks land on separate rows (202, no error).
- The inner `completeProviderFallback` in the route is never called.
- Replies built while nothing was leaving are stored in lead `turns` (and media
  as requested) as if sent.
- Each answered message now runs more Make operations; the plan allowance was
  not checked.
- Watch the first real leads for the duplicate bubble in the root handoff: this
  fix also releases reply media and the closing text.

## 7.12.2026 — one customer book retired from everything shown

Owner decision: the 90th birthday book under `public/imgs/portfolio/birthday/` is no
longer shown or named anywhere (bot, /start, /app, social photos, sales site).
Birthday pictures in the bot are the fictional sample in `public/imgs/sample/`.
The old files stay in `public/` so links already sent keep working.
`tests/noRetiredBookInPublic.test.js` guards it.

## 8.12 night — a free book is paid for from inside the book (funnel 1)

- Pay link: `lib/printPayment.js` (`wt_bal=<event id>&wt_full=1`). The shop plugin charges 690 for it
  only from v37 (`sales-kit/site-2026-12-v37`, outside this repo). **Upload v37 before publishing the
  app**: on an older plugin the same link charges 600 under a "deposit already paid" card.
- `api/createWedding`: a payment that names a free book marks it paid and records the sale once; less
  than the price sets `balanceShort` and the owner mail says so.
- Bot: for every event but a brit, any ask to order, pay or print is the scripted `free_print` action
  (`PRINT_IN_BOOK_REPLY`). The deposit and shop road is a brit's only.
- Not built: linking a lead to the book they opened. `/start` collects no phone, so it needs a token in
  the link the bot sends, and that wording is the owner's.

## 9.12 (later) — an acknowledgment answers nothing

A lead said "כן, תודה" to a question the owner had asked on his own phone (the bot never sees those).
The bot read it as a yes to nothing and asked about the event. Now `isAckOnly` (yes, thanks, done, lovely;
nothing else) after a bot line that asked nothing gets action `ack_value`: a warm word, and once, when
the free link was sent, `ACK_VALUE_STEP` (send the guest link to family, write a first blessing). After that,
or after a goodbye, silence. A yes to a question of ours, a lead who said "later" (plain goodbye) and a first
message are unchanged. The prompt also says: no script question to a message without a question, and a fact
only when it answers what was asked. The bot still does not see what the owner writes from his phone.

## 9.12 (later) — size of the book

The owner: the book is a quality chromo album, hard cover, square 22x22; it can be made 30x30 for +100 ₪.
Said only to whoever asks about size, measures or paper quality (`SIZE_QUESTION` → intent `book_size` →
scripted `answer_size`, `SIZE_FACT` in catalog.js); never in the opening or a price answer. Printing the
larger size stays a manual order by the owner. The bot says a blessing can be raised to 900 characters,
only to whoever asks about characters or pages. (The owner wants 900 as the default of new books too;
that site change waits on local branch keep/default-900-new-books until he says to ship it.)

## 9.12 — photos and length of one blessing

The bot answers it from `BLESSING_FACT` (one photo, another blessing for more, length can be raised to 900),
and it and the page-count answer stay with the bot even when the model asks for a person.
The guest page default is still 210 (`blessingMaxChars`); a lead who asks for more needs it raised in the admin.

## 13.12 — "I see" gets no answer; synagogue events

- A bare «אה אוקיי»/«הבנתי» after a statement is silence (`isUnderstood`); after a question or offer it still goes to the model.
- Mitzvah prompt: a synagogue event is told to write from home before or after, never to scan there on shabbat.
- A remark about the event is read as a doubt and answered in one true line (`CONVERSATION_CRAFT`); an «אוקיי» gets no new argument. «איך זה עובד ומה העלות» gets both (`HOW_LINE`). The model's own wording was not tried yet.
- Open, not code: replies typed on the business phone never reach the bot (the Make flow passes only `messages[]`), so it does not step back. Mute from /admin/sales-leads or «שקט <number>».

## 15.12 — bar/bat mitzvah: say what they get (not pushed until the owner approves the texts)

- Leads asked again "how does it work", asked if it is done before or after the event, or wrote that it
  was not clear, and got a price or a line about a sign at the event. On the mitzvah track those three
  questions are now answered by the system (`explain_how`, in `decisionPolicy.js`; texts in `mitzvah.js`):
  `WHAT_YOU_GET` (link, personal area, hard-cover book that arrives in 14 business days after the
  blessings close, stands for blessings at the event), `HOW_AGAIN` (the same lead asks again: the steps,
  not the same words), `TIMING_LINE` (before and after both work; close about three weeks before).
- A price answer carries `WHAT_YOU_GET` once. A lead who read the two ways after the child's name
  (`SAID_WHAT`) is not told it again. No price in any of these answers unless it was asked.
- Not claimed anywhere: a live view of the book as blessings arrive (nothing in the code listens live).

## 27.12: no contact details on a book document
A book document is readable by anyone. Owner phone and e-mail, the shipping address, e-mail and phone, and
the previous owners live in `wedding_contacts/{weddingId}` (server and admin only), through
`src/lib/server/ownerContacts.js`: join with `withContact`, find a number's books with `booksOfPhone`, never
write these to `weddings`. Old books keep theirs until `scripts/move-owner-details.mjs` runs, which is only
after this is live, and only with Bar's yes.
