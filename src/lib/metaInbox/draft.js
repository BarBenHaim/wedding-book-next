// src/lib/metaInbox/draft.js
//
// One message from Meta in, one checked answer out. Pure apart from the model call, which is
// passed in, so the whole path runs in tests without a key.
//
//   draftMetaReply({ channel: 'instagram'|'messenger', kind: 'dm'|'comment', text, history })
//     → { action: 'reply'|'comment'|'team'|'ignore', reply?, publicReply?, privateReply?, why?, ownerNote }
//
// ownerNote is always set: the owner reads every answer, sent or held, in one line.

import { systemFor, triage } from './playbook'
import { fenceMetaAnswer } from './fence'

const CHANNELS = new Set(['instagram', 'messenger'])
const KINDS = new Set(['dm', 'comment'])
const MAX_HISTORY = 12

const clip = (s, n = 160) => {
    const t = String(s || '').replace(/\s+/g, ' ').trim()
    return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/** history: [{ from: 'them'|'us', text }], oldest first. Returns API messages ending with `text`. */
export function toMessages(history, text) {
    const turns = (Array.isArray(history) ? history : [])
        .filter(turn => turn && typeof turn.text === 'string' && turn.text.trim())
        .slice(-MAX_HISTORY)
        .map(turn => ({ role: turn.from === 'us' ? 'assistant' : 'user', content: turn.text.trim() }))
    turns.push({ role: 'user', content: String(text).trim() })
    // The API wants alternating turns that start with the person: join neighbours of one side.
    const merged = []
    for (const turn of turns) {
        const last = merged[merged.length - 1]
        if (last && last.role === turn.role) last.content += `\n${turn.content}`
        else merged.push({ ...turn })
    }
    while (merged.length && merged[0].role !== 'user') merged.shift()
    return merged
}

export async function draftMetaReply({ channel, kind, text, history = [], username = '' }, { callModel }) {
    const where = CHANNELS.has(channel) ? channel : 'instagram'
    const what = KINDS.has(kind) ? kind : 'dm'
    const who = username ? `@${clip(username, 40)}` : 'מישהו'
    const label = `${where === 'messenger' ? 'מסנג׳ר' : 'אינסטגרם'} ${what === 'comment' ? 'תגובה' : 'הודעה'}`
    const said = clip(text)

    const first = triage(text)
    if (first === 'empty') return { action: 'ignore', why: 'empty', ownerNote: `${label} ריקה מ-${who} (מדבקה, סטורי או קובץ).` }
    if (first === 'ignore') return { action: 'ignore', why: 'not_a_lead', ownerNote: `${label} מ-${who}, לא ליד (ספק או ספאם): «${said}». לא נענה.` }
    if (first === 'team') return { action: 'team', why: 'for_the_team', ownerNote: `${label} מ-${who} צריכה אותך: «${said}». לא נענה.` }

    const firstContact = !(Array.isArray(history) && history.some(turn => turn?.from === 'us'))
    let answer
    try {
        answer = await callModel({ system: systemFor(what, { firstContact }), messages: toMessages(history, text) })
    } catch {
        return { action: 'team', why: 'model_error', ownerNote: `${label} מ-${who}: «${said}». לא הצלחתי לנסח תשובה, היא אצלך.` }
    }
    const checked = fenceMetaAnswer(answer?.text, what)
    if (checked.team) {
        return { action: 'team', why: checked.why, ownerNote: `${label} מ-${who} צריכה אותך: «${said}». (${checked.why})` }
    }
    if (what === 'comment') {
        return {
            action: 'comment', publicReply: checked.publicReply, privateReply: checked.privateReply || null,
            ownerNote: `${label} מ-${who}: «${said}»\nתשובה: «${checked.publicReply}»`,
        }
    }
    return { action: 'reply', reply: checked.reply, ownerNote: `${label} מ-${who}: «${said}»\nתשובה: «${clip(checked.reply, 300)}»` }
}
