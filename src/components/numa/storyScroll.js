// The landing page's moving parts, as the prototype has them: the name typed in either field is written on the
// cover and the buttons, and the scroll turns the photo into a cover, a book that opens, and a book again.
// Works on the DOM the page drew once; nothing here re-renders React. Returns the function that undoes it.

import { nameFit, NAME_MAX } from '@/lib/numa'

const DEFAULT_NAME = 'איתי'

export function startStory(root, openPath) {
    const $ = s => root.querySelector(s)
    const $$ = s => [...root.querySelectorAll(s)]
    let name = ''

    const fields = ['#n1', '#n2'].map($)
    function paint() {
        const typed = name.trim()
        const shown = typed || DEFAULT_NAME
        $$('.nmv').forEach(x => { x.textContent = shown })
        $('#nm').textContent = shown
        $('#nm').style.fontSize = nameFit(shown)
        fields.forEach(f => { if (f !== document.activeElement) f.value = name })
        $('#barBtn').textContent = typed ? `לפתוח את הספר של ${typed}` : 'לפתוח את הספר'
        const to = typed ? `${openPath}?name=${encodeURIComponent(typed)}` : openPath
        $$('[data-open]').forEach(a => a.setAttribute('href', to))
    }
    const onType = e => { name = e.target.value.slice(0, NAME_MAX); paint() }
    const onEnter = e => { if (e.key === 'Enter') window.location.assign($('#barBtn').getAttribute('href')) }
    fields.forEach(f => { f.addEventListener('input', onType); f.addEventListener('keydown', onEnter) })

    const story = $('.story'), stage = $('#stage'), media = $('#media'), frame = $('#frame'), nm = $('#nm')
    const tag = $('.frame .tag'), bub = $('#bub'), spine = $('#spine'), sample = $('#sample')
    const sps = $$('.sp'), caps = $$('.cap'), bar = $('#bar')
    const cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
    const mix = (a, b, t) => a + (b - a) * t
    const seg = (p, a, b) => cl((p - a) / (b - a))
    const ease = t => 1 - Math.pow(1 - t, 3)

    let last = -1, raf = 0, timer = 0
    function frameStep() {
        const r = story.getBoundingClientRect(), H = story.offsetHeight - stage.offsetHeight
        const p = cl(-r.top / H)
        if (Math.abs(p - last) < 0.0005) return
        last = p
        const mw = media.clientWidth, mh = media.clientHeight
        const side = Math.min(mw * 0.8, mh * 0.86, 380)
        const a = ease(seg(p, 0.10, 0.24)) // photo -> cover
        const w = mix(mw, side, a), h = mix(mh, side, a)
        const rot = mix(0, -24, ease(seg(p, 0.30, 0.38))) * (1 - seg(p, 0.40, 0.44))
        const out = seg(p, 0.42, 0.47), back = ease(seg(p, 0.86, 0.93))
        frame.style.width = `${w}px`
        frame.style.height = `${h}px`
        frame.style.borderRadius = `${mix(0, 5, a)}px`
        frame.style.boxShadow = a > 0.02 ? `0 ${30 * a}px ${60 * a}px -20px rgba(15,27,69,${0.55 * a})` : 'none'
        let sc = mix(1, 0.85, out), op = 1 - out, r2 = rot
        if (back > 0) { op = back; sc = mix(0.86, 1, back); r2 = 0 }
        frame.style.transform = `rotateY(${r2}deg) scale(${sc})`
        frame.style.opacity = String(op)
        frame.classList.toggle('book', back > 0.5)
        if (back > 0) frame.style.transform = `rotateY(${mix(0, -16, back)}deg) rotateX(${mix(0, 5, back)}deg) scale(${sc})`
        $('#snote').style.opacity = String(seg(p, 0.47, 0.5) * (1 - seg(p, 0.84, 0.86)))
        nm.style.transform = `scale(${mix(0.82, 1, ease(seg(p, 0, 0.08)))})`
        nm.style.top = `${mix(8, 10, a)}%`
        tag.style.opacity = String(a)
        bub.style.opacity = String(seg(p, 0.20, 0.26) * (1 - seg(p, 0.34, 0.38)))
        spine.style.opacity = String(seg(p, 0.30, 0.36))
        sample.style.opacity = String(1 - a)
        sps.forEach((s, i) => {
            const s0 = 0.46 + i * 0.20, inP = ease(seg(p, s0, s0 + 0.06)), outP = seg(p, s0 + 0.17, s0 + 0.21)
            s.style.opacity = String(inP * (1 - outP))
            s.style.transform = `rotateY(${mix(80, 0, inP)}deg) translateX(${mix(0, -30, outP)}px)`
        })
        const was = stage.classList.contains('started')
        stage.classList.toggle('started', p > 0.03)
        // the stage changes height when the first screen folds away: measure again once it has
        if (was !== (p > 0.03)) timer = setTimeout(() => { last = -1; onScroll() }, 480)
        const ci = p < 0.03 ? -1 : p < 0.17 ? 0 : p < 0.29 ? 1 : p < 0.44 ? 2 : p < 0.66 ? 3 : p < 0.86 ? 4 : 5
        caps.forEach(c => c.classList.toggle('on', Number(c.dataset.c) === ci))
    }
    function setBar() {
        const y = window.scrollY, end = story.offsetTop + story.offsetHeight - window.innerHeight * 0.6
        bar.classList.toggle('on', y > window.innerHeight * 0.25)
        bar.classList.toggle('mini', y > end)
        root.style.setProperty('--barh', `${bar.classList.contains('on') && !bar.classList.contains('mini') ? bar.offsetHeight : 0}px`)
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; frameStep() }) }
    const onResize = () => { last = -1; onScroll(); setBar() }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('scroll', setBar, { passive: true })
    window.addEventListener('resize', onResize)

    paint()
    frameStep()
    setBar()

    return () => {
        fields.forEach(f => { f.removeEventListener('input', onType); f.removeEventListener('keydown', onEnter) })
        window.removeEventListener('scroll', onScroll)
        window.removeEventListener('scroll', setBar)
        window.removeEventListener('resize', onResize)
        cancelAnimationFrame(raf)
        clearTimeout(timer)
    }
}
