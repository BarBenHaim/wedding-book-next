// /w/<slug>/share: WhatsApp with the message for the guests already written. A short address to put in
// a chat instead of a long encoded one. It carries the guests' link only.
export const dynamic = 'force-dynamic'

export async function GET(req, { params }) {
    const { slug } = await params
    const base = (process.env.NEXT_PUBLIC_BASE_URL || new URL(req.url).origin).replace(/\/$/, '')
    const text = `נשמח שתכתבו ברכה ותוסיפו תמונה לספר שלנו, לוקח שתי דקות מהטלפון 💛\n${base}/w/${encodeURIComponent(slug)}`
    return Response.redirect(`https://wa.me/?text=${encodeURIComponent(text)}`, 302)
}
