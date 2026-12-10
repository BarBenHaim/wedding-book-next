'use client'

// The frame of every "get into my book" screen (/login, /enter), in the glass
// look: the evening sky over a Jerusalem wall, and one clean card standing on
// it. No site nav: this is a funnel page, and the only goal is the next tap.

import { GlassBehind } from '@/components/GlassList/GlassList'
import { heeboDisplay } from '@/app/fonts'

export const AUTH = {
    ink: '#1c160d',
    accent: '#7a5416',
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
            <GlassBehind share={0.34} max={300} />
            <a href='https://weddingtales.co.il' aria-label='Wedding Tales' className='mb-9 block select-none no-underline'>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src='/brand/logo-on-dark.png' alt='Wedding Tales' width='278' height='46' className='block h-[42px] w-auto' />
            </a>
            <main className='w-full max-w-[440px] rounded-[28px] bg-[#fffdf8] px-6 py-8 shadow-[0_30px_60px_-28px_rgba(40,24,4,.65)] sm:px-10'>
                {title && <h1 className='m-0 text-center text-[28px] font-black leading-tight'>{title}</h1>}
                {subtitle && <p className='mt-2 mb-0 text-center text-[15.5px] leading-relaxed' style={{ color: AUTH.muted }}>{subtitle}</p>}
                <div className={title || subtitle ? 'mt-6' : ''}>{children}</div>
            </main>
            <p className='mt-6 rounded-full bg-[rgba(36,24,10,.72)] px-5 py-2.5 text-center text-[14px] text-white'>
                בעיה בכניסה?{' '}
                <a href='https://wa.me/972515350253' target='_blank' rel='noopener noreferrer' className='font-bold text-white underline underline-offset-4'>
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
    background: 'linear-gradient(180deg,#46331c,#241708)',
    boxShadow: '0 14px 26px -14px rgba(36,23,8,.75)',
}
