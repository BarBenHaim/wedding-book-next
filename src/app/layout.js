// src/app/layout.tsx
import './globals.css'
import Script from 'next/script'
import Header from '@/components/Header/Header'
import Hall from '@/components/Hall/Hall'
import {
    geistSans,
    geistMono,
    notoHebrew,
    frankRuhl,
    secular,
    davidLibre,
    heebo,
    assistant,
    greatVibes,
    cinzel,
    parisienne,
    cormorant,
    playfairSC,
} from './fonts'

// What a shared link shows when its page says nothing of its own (/start, the guest pages and
// the book links name theirs). The picture is drawn by lib/shareCard.js.
export const metadata = {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://app.weddingtales.co.il'),
    title: 'ספר הברכות · Wedding Tales',
    description: 'ברכות ותמונות מהאורחים, בספר אחד שנשאר',
    openGraph: {
        type: 'website',
        locale: 'he_IL',
        siteName: 'Wedding Tales',
        images: [{ url: '/og/default.jpg', width: 1200, height: 630, type: 'image/jpeg' }],
    },
}

// Next.js 15 viewport export — viewport-fit=cover lets the page
// extend under the iOS notch / home indicator, which is REQUIRED
// for env(safe-area-inset-top) / env(safe-area-inset-bottom) to
// return real values. Without this, those env() calls return 0
// even on notched devices and content gets clipped.
export const viewport = {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    themeColor: '#14183A',
}

export default function RootLayout({ children }) {
    return (
        <html lang='he' dir='rtl'>
            <body
                suppressHydrationWarning
                className={`
          antialiased
          ${geistSans.variable} ${geistMono.variable}
          ${notoHebrew.variable} ${frankRuhl.variable}
          ${secular.variable} ${davidLibre.variable} ${heebo.variable}
          ${assistant.variable}
          ${greatVibes.variable} ${cinzel.variable} ${parisienne.variable}
          ${cormorant.variable} ${playfairSC.variable}
          `}
            >
                {/* Microsoft Clarity — session recordings + heatmaps,
                    site-wide. next/script with afterInteractive loads it
                    async right after hydration (the App Router equivalent
                    of the docs' <head> snippet) without blocking paint. */}
                <Script id='ms-clarity' strategy='afterInteractive'>
                    {`(function(c,l,a,r,i,t,y){
                        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
                        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
                        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
                    })(window, document, "clarity", "script", "xhmexj42pw");`}
                </Script>
                <Header />
                <Hall>{children}</Hall>
            </body>
        </html>
    )
}
