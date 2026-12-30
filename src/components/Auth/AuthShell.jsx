'use client'

// The frame of every "get into my book" screen (/login, /enter): since 30.12 the same light look as
// the guest's page and the owner's screens (parchment, navy watercolour, gold), one clean card on it.
// No site nav: this is a funnel page, and the only goal is the next tap.

import { frankRuhl, heeboDisplay } from '@/app/fonts'

export const AUTH = {
    ink: '#1f2d52',
    accent: '#9a7433',
    paper: '#f4efe6',
    line: 'rgba(122,84,22,.28)',
    muted: '#54462f',
}

export default function AuthShell({ children, title, subtitle }) {
    return (
        <div
            dir='rtl'
            className={`${heeboDisplay.className} relative isolate min-h-[100dvh] flex flex-col items-center px-4 pt-8 pb-10`}
            style={{ color: AUTH.ink }}
        >
            <div aria-hidden='true' className='fixed inset-0 -z-10 bg-[#f6ecd6] bg-cover bg-center' style={{ backgroundImage: "url('/guest/wash.webp')" }} />
            <a href='https://weddingtales.co.il' aria-label='Wedding Tales' className='mb-8 block select-none no-underline'>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src='/brand/logo.svg' alt='Wedding Tales' width='118' height='42' className='block h-[34px] w-auto' />
            </a>
            <main className='w-full max-w-[440px] rounded-[28px] border border-[rgba(182,138,62,.35)] bg-[rgba(255,253,247,.95)] px-6 py-8 shadow-[0_22px_44px_-24px_rgba(31,45,82,.55)] sm:px-10'>
                {title && <h1 className={`${frankRuhl.className} m-0 text-center text-[30px] font-bold leading-tight`}>{title}</h1>}
                {subtitle && <p className='mt-2 mb-0 text-center text-[15.5px] leading-relaxed' style={{ color: AUTH.muted }}>{subtitle}</p>}
                <div className={title || subtitle ? 'mt-6' : ''}>{children}</div>
            </main>
            <p className='mt-6 rounded-full bg-[rgba(255,253,247,.85)] px-5 py-2.5 text-center text-[14px]' style={{ color: AUTH.muted }}>
                בעיה בכניסה?{' '}
                <a href='https://wa.me/972515350253' target='_blank' rel='noopener noreferrer' className='font-bold underline underline-offset-4' style={{ color: AUTH.ink }}>
                    כתבו לנו בוואטסאפ
                </a>
            </p>
        </div>
    )
}

export const fieldCls =
    'w-full rounded-[14px] border bg-white px-4 py-3.5 text-[16px] font-medium outline-none transition-shadow placeholder:text-[#9b8c72] focus:shadow-[0_0_0_3px_rgba(255,185,56,.55)]'

export const primaryBtnCls =
    'flex w-full items-center justify-center rounded-[14px] px-6 py-4 text-[17px] font-extrabold text-white transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-60'

export const primaryBtnStyle = {
    color: '#fff',
    border: 0,
    background: 'linear-gradient(180deg,#2c3e6b,#1f2d52)',
    boxShadow: '0 12px 24px -14px rgba(20,30,60,.9)',
}
