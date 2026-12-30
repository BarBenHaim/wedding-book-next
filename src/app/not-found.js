// Branded not-found — a lost visitor is still a visitor. The sky and the wall,
// and two useful doors: the album page and the landing.
import Link from 'next/link'
import { GlassBehind } from '@/components/GlassList/GlassList'

export default function NotFound() {
    return (
        <div dir='rtl' className='wt-lost' style={{
            position: 'relative', isolation: 'isolate', minHeight: 'calc(100dvh - 66px)',
            display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '60px 16px 40px', color: '#1c160d',
        }}>
            <GlassBehind share={0.34} max={300} />
            <div style={{
                width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, textAlign: 'center',
                padding: '32px 24px', borderRadius: 28, background: '#fffdf8', boxShadow: '0 30px 60px -28px rgba(40,24,4,.65)',
            }}>
                <h1 style={{ margin: 0, fontSize: 28, fontWeight: 900 }}>הדף הזה לא נמצא</h1>
                <p style={{ margin: 0, color: '#54462f', fontSize: 15.5, lineHeight: 1.7 }}>
                    אולי הקישור השתנה או שהוקלד חלקית. אבל אם כבר הגעתם —
                    אולי תפתחו ספר ברכות? 🙂
                </p>
                <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                    <Link href='https://weddingtales.co.il/album/' style={{
                        background: 'linear-gradient(180deg,#46331c,#241708)', color: '#fff', textDecoration: 'none',
                        padding: '14px 26px', borderRadius: 14, fontWeight: 800, fontSize: 15,
                        boxShadow: '0 14px 26px -14px rgba(36,23,8,.75)',
                    }}>
                        לאלבום הברכות ←
                    </Link>
                    <Link href='https://weddingtales.co.il' style={{
                        border: '1px solid rgba(122,84,22,.32)', color: '#1c160d', textDecoration: 'none',
                        padding: '13px 24px', borderRadius: 14, fontWeight: 700, fontSize: 15, background: '#fff',
                    }}>
                        לעמוד הבית
                    </Link>
                </div>
            </div>
        </div>
    )
}
