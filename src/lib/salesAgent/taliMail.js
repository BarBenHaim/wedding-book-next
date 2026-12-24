// What Tali passes to the team, mailed to the business's own inbox. The WhatsApp alert that Make
// sends is dropped when the owner has not written to the business number for a day.
import nodemailer from 'nodemailer'

const APP = 'https://app.weddingtales.co.il'

export async function mailTaliAlert(text) {
    try {
        const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS } })
        await transporter.sendMail({
            from: `"Wedding Tales" <${process.env.MAIL_USER}>`, to: process.env.MAIL_USER,
            subject: 'טלי: ליד מחכה לך', text: `${text}\n\n${APP}/admin/sales-leads`,
        })
        return true
    } catch (error) {
        console.warn('[sales-agent] Tali alert not mailed', error?.code || 'UNKNOWN')
        return false
    }
}
