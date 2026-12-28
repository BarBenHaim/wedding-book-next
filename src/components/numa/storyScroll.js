// The landing page's one moving part: scrolling turns the pages of the book, spine on the right as in a Hebrew
// book, and keeps the line above it in step. Also shows the name bar once the first screen is behind.
// Works on the DOM the page drew; nothing here re-renders React. Returns the function that undoes it.

export function startStory(root) {
    const story = root.querySelector('.story')
    const stage = root.querySelector('.stage')
    const hero = root.querySelector('.hero')
    const bar = root.querySelector('.bar')
    const leaves = [...root.querySelectorAll('.leaf')]
    const caps = [...root.querySelectorAll('.cap')]
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const cl = v => Math.min(1, Math.max(0, v))

    let raf = 0
    function paint() {
        raf = 0
        const run = story.offsetHeight - stage.offsetHeight
        const p = cl((60 - story.getBoundingClientRect().top) / run)
        // one stretch of the scroll per leaf that turns; the last page stays
        const turns = leaves.length - 1
        const at = p * (turns + 0.35)
        leaves.forEach((leaf, i) => {
            if (i === turns) return
            const t = cl((at - i - 0.3) / 0.62)
            const e = still ? Math.round(t) : t * t * (3 - 2 * t)
            leaf.style.transform = `rotateY(${e * 112}deg)`
            leaf.style.opacity = String(1 - cl((e - 0.62) / 0.2))
        })
        const page = Math.min(turns, Math.floor(at + 0.35))
        caps.forEach((c, i) => c.classList.toggle('on', i === page))
        bar.classList.toggle('on', hero.getBoundingClientRect().bottom < 120)
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(paint) }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    paint()

    return () => {
        window.removeEventListener('scroll', onScroll)
        window.removeEventListener('resize', onScroll)
        cancelAnimationFrame(raf)
    }
}
