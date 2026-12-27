// SERVER ONLY. A short mail to the business's own inbox. Best effort: it never fails what it reports on.
import nodemailer from 'nodemailer'

export async function teamNote(subject, lines) {
    try {
        if (!process.env.MAIL_USER || !process.env.MAIL_PASS) return
        const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS } })
        await transporter.sendMail({ from: `"Wedding Tales" <${process.env.MAIL_USER}>`, to: process.env.MAIL_USER, subject, text: lines.join('\n') })
    } catch (error) {
        console.warn('[team-note] not sent', error?.code || 'UNKNOWN')
    }
}
