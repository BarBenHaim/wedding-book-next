# טלי on Meta: the Make scenarios

The brain is `POST /api/meta-inbox/reply` (src/lib/metaInbox). Make only carries messages in and answers out,
as it does for WhatsApp. Two scenarios, both OFF until the owner says yes.

## Vercel variables
- `META_INBOX_ENABLED=true` turns the route on (404 otherwise).
- `META_INBOX_SECRET=<long random>`: the same value goes in Make's HTTP header `x-meta-inbox-secret`.
- `META_INBOX_SEND=true` lets Make send. Without it every answer comes back with `send: false`, and Make only
  passes `ownerNote` (the drafted answer) to the owner.
- `META_INBOX_CHECKOUT_URL`: the 190 ₪ checkout link once it is live. Until then the album page's price section.

## Scenario 1: Instagram DMs and comments
1. Instagram for Business (Facebook login) › Watch events (webhook): messages and comments of weddingtales.il.
2. Filter: drop events sent by the account itself (echo), story mentions and reactions.
3. HTTP › Make a request: POST the route with `{ channel: 'instagram', kind: 'dm'|'comment', text, username }`.
4. Router on the answer:
   - `send && action == 'reply'` → send the DM (within 24 hours of their last message).
   - `send && action == 'comment'` → Instagram › Create a reply to the comment with `publicReply`.
   - always → `ownerNote` to the owner (WhatsApp message to his number, as the sales bot does today).

## Scenario 2: Facebook Messenger and Page comments
Facebook Messenger › Watch messages → the same HTTP call with `channel: 'messenger'` → Messenger › Send a message
(messaging_type RESPONSE). A Page or ad comment can get `privateReply` with `recipient.comment_id`.

## What is not covered yet
- Comments on ads: Windsor and Higgsfield cannot read them. Make's Instagram webhook receives comments on the
  account's media; whether that includes ad comments was not tested.
- No memory per person yet: `history` is optional. The first version answers each message on its own, and
  introduces herself only when `history` holds no message of ours.
