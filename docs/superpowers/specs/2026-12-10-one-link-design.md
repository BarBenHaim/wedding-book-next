# One link per book, and a cover made from a photo

Approved by the owner in chat, 10.12.2026, from a two-screen sketch.

## Intent

The owner loves "upload a photo, get cover styles" and wants it to be the only way to choose a
cover, available to new customers, existing customers and himself. He does not want to send a
customer several different links (view the book, fix the blessings, share with guests).

## Goals

- A cover is: one photo, one of four looks (`depth`, `arch`, `bleed`, `gold`), one colour.
- One no-sign-in link per book that holds: the cover, sending the guest link on WhatsApp,
  viewing the book, fixing blessings and paying for print.
- In the admin, next to each book: send that link, change that cover.

## Not goals

- Removing any look from the `LOOKS` table. Books already wearing a painting, the classic
  cover or a hand-made cover keep it.
- Replacing the signed-in portal or any link already sent. All keep working.
- Changing the mails or the bot's messages.

## Constraints

- A new book without a photo gets the classic name cover, with no row of choices.
- The link is the whole authorisation, as the manage link already is. Through it the server
  accepts only look, tone, name and two picture addresses inside that event's own folder, and
  builds the cover itself.
- The cover that was there can be put back later, not only while the window is open.
- The WhatsApp button sends the guest link, never the owner's link.
- The print row appears only for a book that still owes the full price.

## Approaches

1. **Grow `/manage/<token>` into the book's home (chosen).** No sign-in, the token, the
   revocation and the admin panel already exist, and links already sent become the new screen.
2. Make the signed-in portal the one link. It already has most of the buttons, but many owners
   never sign in, and an enter link expires.
3. A new route with a new kind of token. Adds a third link beside the two that exist.

## Shape

- `/manage/<token>`: the book's home. `?cover=1` opens the cover window.
- `/manage/<token>/blessings`: the blessings screen that used to be at `/manage/<token>`.
- `GET /api/manage/<token>?home=1`, `POST` actions `cover` and `coverUndo`.
- `wedding.coverDesignPrevious`: the whole `coverDesign` as it was before the link changed it.
