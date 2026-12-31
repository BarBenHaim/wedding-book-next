'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStorageBlocked, useViaOurDomain } from '@/lib/storageReach'
import { getBlessingText } from '@/lib/normalizeText'
import { resolveActiveTemplate } from '@/lib/presetFilters'
import { resolveTextureUrl } from '@/lib/resolveAsset'
import { pageScale } from '@/lib/pageGeometry'
import { resolvePhotoStyle } from '@/lib/bookDesignSchema'
import { mergePageStyle, pageStyleOf, surfacePosition } from '@/lib/pageStyle'
import { withDefaultFont } from '@/lib/blessingFonts'
import { isBlankPage } from '@/lib/entryKinds'
import { pageFitFactor, nameFontPercent } from '@/lib/fontFit'
import { validTextBox, keepLastWords } from '@/lib/pageThemes'
import FramedPhoto from '../FramedPhoto/FramedPhoto'
import PolaroidPageLayout from '../PolaroidPageLayout/PolaroidPageLayout'
import ScrapbookPageLayout from '../ScrapbookPageLayout/ScrapbookPageLayout'
import NotebookPageLayout from '../NotebookPageLayout/NotebookPageLayout'
import CollagePageLayout from '../CollagePageLayout/CollagePageLayout'
import WindowPageLayout from '../WindowPageLayout/WindowPageLayout'
import DuoPageLayout from '../DuoPageLayout/DuoPageLayout'
import ComposedPageLayout from '../ComposedPageLayout/ComposedPageLayout'
import StickerLayer from '../StickerLayer/StickerLayer'
import { stickerShownOn } from '@/lib/stickers'
import { artSafeBottomPct, artSafeTopPct, SQUEEZE_STEPS, MAX_SQUEEZED_TEXT_WIDTH_PCT, contentFits } from '@/lib/artSafeArea'

// Beyond this many characters a collage page falls back to the classic layout (see the dispatcher below).
// The longest blessing each fixed-box layout can show whole; past it the page is laid out as a classic one.
const FIXED_BOX_MAX_CHARS = Object.freeze({ polaroid: 180, scrapbook: 180, notebook: 250, collage: 180 })

function BookPageBody({ entry: savedEntry, styleSettings: savedStyle, scaledWidth, scaledHeight }) {
    // On a network that blocks Google's storage host, show the photo and
    // the page's artwork through our own domain (src/lib/storageReach.js).
    // Everywhere else these two lines hand back the very same objects.
    const storageBlocked = useStorageBlocked(savedEntry, savedStyle)
    const entry = useViaOurDomain(savedEntry, storageBlocked)
    const incomingStyle = useViaOurDomain(savedStyle, storageBlocked)
    // ── Album-mode photo overrides ───────────────────────────────────
    // Resolved ONCE, here, before anything reads the design — every
    // layout below (duo, polaroid, scrapbook, notebook, collage) and
    // the classic renderer receive the already-resolved object, so the
    // album-mode margins/size apply everywhere without each layout
    // having to know the rule. Returns the SAME object when the design
    // has no album override or the page is cropping, so the common
    // case costs nothing and re-renders exactly as before.
    //
    // ── Per-page overrides ───────────────────────────────────────────
    // Merged HERE, and nowhere else. Every surface that renders a book
    // page - the flipbook, the digital edition, the PDF exports, the
    // print exporter, the thanks-page preview - goes through this
    // component, so one merge is the difference between the operator's
    // per-page work being everywhere and it being in whichever screens
    // somebody remembered to patch.
    //
    // It runs BEFORE resolvePhotoStyle and AFTER the caller's own
    // resolution, which is what lets a single page crop inside an
    // album-mode book: the more specific instruction wins.
    const styleSettings = withDefaultFont(resolvePhotoStyle(mergePageStyle(incomingStyle, pageStyleOf(entry))))
    // A page theme's words page keeps its content inside the calm area of its picture (margins per side).
    const textBox = validTextBox(styleSettings.textBox)

    // ── Fit between the art ─────────────────────────────────────────────
    // A long blessing next to a photo used to run past the page: cut off at the bottom edge, or down
    // over the skyline / stripes / arches of the background. After layout the classic page measures its
    // content against the band the art leaves free (and the page padding). If it does not fit, the photo
    // shrinks first, then the font a little further than the length-based fit already did. A page that
    // fits is never touched: step 0 is exactly the design.
    const rootRef = useRef(null)
    const [squeeze, setSqueeze] = useState(0)
    const [fontsTick, setFontsTick] = useState(0)
    const [sizeTick, setSizeTick] = useState(0)
    const fitSig = [
        entry?.name, getBlessingText(entry), entry?.imageUrl, entry?.imgAspect, entry?._split, entry?._photo,
        styleSettings.backgroundUrl, styleSettings.fontSizePercent, styleSettings.imageStyle?.width, styleSettings.pagePadding,
        styleSettings.photoFrameInset, styleSettings.textMaxWidth,
        styleSettings.textMarginTop, styleSettings.imageMarginTop, styleSettings.imageMarginBottom, styleSettings.nameMarginTop,
        styleSettings.nameMarginBottom, styleSettings.textLineHeight, styleSettings.fontClass, textBox ? Object.values(textBox).join(',') : '', scaledWidth, scaledHeight, fontsTick,
    ].join('|')
    const lastSig = useRef(fitSig)
    useEffect(() => {
        // Web fonts swap in after the first layout and change the line breaks: measure again once they are in.
        let alive = true
        if (typeof document !== 'undefined' && document.fonts?.ready) document.fonts.ready.then(() => alive && setFontsTick(1))
        return () => {
            alive = false
        }
    }, [])
    // A flipbook mounts its other pages hidden (no size), and a photo or a font can land after the
    // first layout. Measure again whenever the page or anything on it changes size, or it is never fitted.
    useEffect(() => {
        const el = rootRef.current
        if (!el || typeof ResizeObserver === 'undefined') return undefined
        const observer = new ResizeObserver(() => setSizeTick(tick => tick + 1))
        observer.observe(el)
        for (const child of el.children) observer.observe(child)
        return () => observer.disconnect()
    }, [entry?.id, entry?._split, entry?.imageUrl])
    useLayoutEffect(() => {
        if (lastSig.current !== fitSig) {
            lastSig.current = fitSig
            if (squeeze !== 0) {
                setSqueeze(0)
                return
            }
        }
        const el = rootRef.current
        if (!el || el.clientHeight < 40 || squeeze >= SQUEEZE_STEPS.length - 1) return
        let top = Infinity
        let bottom = 0
        for (const child of el.children) {
            const cs = getComputedStyle(child)
            if (cs.position === 'absolute') continue
            top = Math.min(top, child.offsetTop - (parseFloat(cs.marginTop) || 0))
            bottom = Math.max(bottom, child.offsetTop + child.offsetHeight + (parseFloat(cs.marginBottom) || 0))
        }
        if (!Number.isFinite(top)) return
        const H = el.clientHeight
        const fits = contentFits({
            top,
            bottom,
            pageHeight: H,
            padTop: ((textBox?.top ?? styleSettings.pagePadding ?? 4) / 100) * H,
            padBottom: ((textBox?.bottom ?? styleSettings.pagePadding ?? 4) / 100) * H,
            artTop: (artSafeTopPct(styleSettings.backgroundUrl) / 100) * H,
            artBottom: (artSafeBottomPct(styleSettings.backgroundUrl) / 100) * H,
            centered: !entry?.imageUrl,
            // the art fades out at its inner edge: letting the text's last line touch the last 2% of the band keeps an ordinary page as designed
            slack: H * 0.02,
        })
        if (!fits) setSqueeze(squeeze + 1)
    })
    const squeezeStep = SQUEEZE_STEPS[Math.min(squeeze, SQUEEZE_STEPS.length - 1)]

    // ── Layout dispatcher ────────────────────────────────────────────────
    // Branch on `styleSettings.template` BEFORE any classic-template logic.
    // Keep ACTIVE templates here; retired layouts stay on disk as orphan
    // code (no import, no branch) so they can be re-enabled later if the
    // user changes their mind.
    //
    // Active templates: polaroid, scrapbook, notebook, collage. Anything
    // else (incl. legacy values that may live in older Firestore docs)
    // falls through to the classic renderer below.
    //
    // Retired (orphan files, no import):
    //   editorial, diptych, locket, story, minimal, hero, fullbleed,
    //   ketubah, stamp, confetti, poster — pruned in the spring 2026
    //   curation pass after side-by-side review.
    // Spread-alignment divider leaf (produced by expandBookPages padToSpread):
    // a slim, intentional blank page with a faint centered ornament on the
    // book's own background. Keeps a split blessing's text + photo facing on a
    // single open spread. Rendered uniformly for every template.
    if (entry?._divider) {
        const dividerSurface = styleSettings.backgroundUrl || resolveTextureUrl(styleSettings.texture)
        const { w: dw } = pageScale(scaledWidth, scaledHeight)
        return (
            <div
                className='flex items-center justify-center'
                style={{
                    width: '100%',
                    height: '100%',
                    backgroundColor: styleSettings.backgroundColor || '#fdfaf3',
                    backgroundImage: dividerSurface ? `url(${dividerSurface})` : 'none',
                    backgroundSize: 'cover',
                    backgroundPosition: surfacePosition(styleSettings),
                    backgroundRepeat: 'repeat',
                }}
            >
                <svg viewBox='0 0 24 24' width={dw(7)} height={dw(7)} fill={styleSettings.fontColor || '#c9a44e'} style={{ opacity: 0.22 }}>
                    <path d='M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z' />
                </svg>
            </div>
        )
    }

    // ── Blank page (kind: 'blank') ───────────────────────────────────
    // An empty leaf the super-admin inserted on purpose (entryKinds.js).
    // The page surface exactly as the classic layout paints it — the
    // book's background and its frame overlay — and nothing else: no
    // ghost name, no empty notebook card, no collage sparkles. Resolved
    // AFTER the per-page style merge, so a blank page can still be given
    // its own background through the page picker. Rendered uniformly
    // for every template.
    if (isBlankPage(entry)) {
        const blankSurface = styleSettings.backgroundUrl || resolveTextureUrl(styleSettings.texture)
        const { w: bw, h: bh } = pageScale(scaledWidth, scaledHeight)
        return (
            <div
                className='relative box-border overflow-hidden'
                data-blank-page='true'
                style={{
                    width: '100%',
                    height: '100%',
                    backgroundColor: styleSettings.backgroundColor || '#fdfaf3',
                    backgroundImage: blankSurface ? `url(${blankSurface})` : 'none',
                    backgroundRepeat: 'repeat',
                    backgroundSize: 'cover',
                    backgroundPosition: surfacePosition(styleSettings),
                    borderRadius: bw(styleSettings.borderRadius || 0),
                    padding: bh(styleSettings.pagePadding ?? 4),
                }}
            >
                {styleSettings.frame && (
                    <img
                        src={styleSettings.frame}
                        alt=''
                        className='absolute top-0 left-0 w-full h-full pointer-events-none'
                        style={{ zIndex: 10, objectFit: 'cover' }}
                    />
                )}
            </div>
        )
    }

    // ── Duo composition — two blessings on one page ──────────────────
    // Produced by expandBookPages when the preset's composition layer
    // sets entriesPerPage: 2. Renders on the same page surface with an
    // ornament divider between the two blocks (see DuoPageLayout).
    if (entry?._duo) {
        return (
            <DuoPageLayout
                entry={entry}
                styleSettings={styleSettings}
                scaledWidth={scaledWidth}
                scaledHeight={scaledHeight}
            />
        )
    }

    // ── Composed page — the planner's own arrangement ────────────────
    // Produced by expandBookPages in `composition: 'smart'`, where
    // greetingPlan chose a rough for these entries rather than a rule
    // being applied to each of them in turn. The page carries its own
    // slots, so it is placed by coordinates and not by this file.
    if (entry?._composed) {
        return (
            <ComposedPageLayout
                entry={entry}
                styleSettings={styleSettings}
                scaledWidth={scaledWidth}
                scaledHeight={scaledHeight}
            />
        )
    }

    // ── Blessing-page template override ──────────────────────────────
    // `styleSettings.blessingTemplate` lets the studio pick a SEPARATE
    // layout for blessing-only pages — i.e. the text page of an
    // auto-split entry (_split === 'text') and any entry that has no
    // photo at all. The photo page / combined pages keep the book's
    // main `template`. Unset (or 'inherit') → same template everywhere,
    // exactly the pre-feature behavior. Logic in presetFilters.js.
    const activeTemplate = resolveActiveTemplate(entry, styleSettings)

    const passThrough = {
        entry,
        styleSettings:
            activeTemplate === styleSettings?.template
                ? styleSettings
                : { ...styleSettings, template: activeTemplate },
        scaledWidth,
        scaledHeight,
    }
    // These layouts keep the blessing in a box of a fixed size. A blessing too long for it would run off
    // the page, so that one page is laid out as a classic page (the rest of the book keeps its look).
    const fitsItsBox = (getBlessingText(entry) || '').length <= (FIXED_BOX_MAX_CHARS[activeTemplate] ?? Infinity)
    if (activeTemplate === 'polaroid' && fitsItsBox) return <PolaroidPageLayout {...passThrough} />
    if (activeTemplate === 'scrapbook' && fitsItsBox) return <ScrapbookPageLayout {...passThrough} />
    if (activeTemplate === 'notebook' && fitsItsBox) return <NotebookPageLayout {...passThrough} />
    if (activeTemplate === 'collage' && fitsItsBox) return <CollagePageLayout {...passThrough} />
    if (activeTemplate === 'window') return <WindowPageLayout {...passThrough} />

    // ── Classic layout (default) ─────────────────────────────────────────
    // getBlessingText collapses whitespace to one line by default, but if
    // entry.preserveLineBreaks is true the admin opted this entry into
    // keep-as-typed mode and we return the raw stored text (the templates
    // already use white-space: pre-line so \n characters render).
    const cleanText = styleSettings.keepLastWords ? keepLastWords(getBlessingText(entry)) : getBlessingText(entry)
    const resolvedTexture = resolveTextureUrl(styleSettings.texture)
    // Spring 2026: the studio collapsed frames + textures + page bgs
    // into one "background" gallery, written to the unified
    // `backgroundUrl` field. We still honor texture/frame for legacy
    // presets, but if backgroundUrl is set it takes precedence as the
    // page surface. Frames continue to render as a separate overlay
    // (see below) so legacy frame-as-overlay presets stay visually
    // intact.
    const surfaceUrl = styleSettings.backgroundUrl || resolvedTexture
    const hasName = Boolean(entry.name)
    const hasText = Boolean(cleanText)
    const hasImage = Boolean(entry.imageUrl)
    // Per-event max blessing length can now be up to 1200 chars. The page
    // is fixed-height + overflow-hidden, so long text would clip — shrink
    // the body font as the blessing grows, more when a photo shares the
    // slot, so it always fits and stays readable.
    const _blessingLen = (cleanText || '').length
    // `fontFitTarget` is the length beyond which the body font starts to
    // shrink; `fontMinFactor` is the readable floor it never goes below.
    // Both are tunable per-preset from the studio so the owner can balance
    // text size against the photo (a long blessing + photo no longer
    // collapses to an unreadable size).
    // Shared with DuoPageLayout and with the per-page editor, which has
    // to show the operator the size their slider actually produces.
    const fontFitFactor = pageFitFactor({ textLength: _blessingLen, hasImage, styleSettings })

    // Per-blessing text direction — detect the dominant script so a Hebrew
    // blessing flows RTL and an English one LTR. Critical for mixed books
    // (some guests write Hebrew, some English) so punctuation/wrapping and
    // alignment land correctly on EACH blessing independently.
    const detectDir = t => {
        const s = String(t || '')
        const heb = (s.match(/[֐-׿]/g) || []).length
        const lat = (s.match(/[A-Za-z]/g) || []).length
        return lat > heb ? 'ltr' : 'rtl'
    }
    const blessingDir = detectDir(cleanText)
    const nameDir = detectDir(entry.name)
    // Alignment preset: 'auto' follows each blessing's language (Hebrew →
    // right, English → left); 'right' | 'center' | 'left' force it regardless
    // of language. Default stays 'center' so existing books look unchanged.
    const _alignFor = (pref, dir) =>
        pref === 'auto' ? (dir === 'rtl' ? 'right' : 'left') : pref
    const resolvedTextAlign = _alignFor(styleSettings.textAlign ?? 'center', blessingDir)
    const resolvedNameAlign = _alignFor(styleSettings.nameAlign ?? 'center', nameDir)

    const elementsCount = [hasName, hasText, hasImage].filter(Boolean).length
    const onlyOne = elementsCount === 1
    // Vertical anchoring: TOP-ANCHORED so the studio's spacing sliders
    // (nameMarginTop / imageMarginTop / textMarginTop) are literal
    // distances from the top of the page (after pagePadding) — 0 means
    // "starts at the very top". Deterministic, preset-author-controlled.
    // ONLY photo-less pages (blessing-text pages, the auto-split text
    // page) center vertically. A page WITH a photo — including photo-
    // only album/split pages — always obeys the preset's margins, so
    // the photo lands exactly inside framed presets' photo window
    // instead of drifting to the vertical center.
    const centerBlock = !hasImage
    // Layout-solo: ONLY photo-less single-element pages collapse their
    // margins (the centered text page). A page WITH a photo keeps the
    // preset's full geometry even when name/text are missing — the
    // missing name renders as an invisible GHOST that still occupies
    // its exact line + margins, so the photo lands at precisely the
    // same y as on a fully-populated page (owner requirement: "the
    // template must hold as if the name were there").
    const soloLayout = onlyOne && !hasImage
    const ghostName = hasImage && !hasName

    const { w, h } = pageScale(scaledWidth, scaledHeight)
    const boxPadding = textBox
        ? `${h(textBox.top)}px ${w(textBox.right)}px ${h(textBox.bottom)}px ${w(textBox.left)}px`
        : h(styleSettings.pagePadding ?? 4)

    // ── Smart-album pair page: two PORTRAIT photos side by side ──────
    // Each column sizes to its own aspect (contain — zero crop) inside
    // the page surface. Produced by bookPages photoLayout 'smart'.
    if (entry?._photoPair) {
        const pad = w(styleSettings.pagePadding ?? 4)
        const gap = w(3)
        const colW = (scaledWidth - pad * 2 - gap) / 2
        const maxColH = scaledHeight - pad * 2
        return (
            <div
                className='relative flex items-center box-border overflow-hidden'
                style={{
                    width: '100%',
                    height: '100%',
                    // inline (not the utility class) — the spacing-contract
                    // guard reserves that class for centerBlock alone.
                    justifyContent: 'center',
                    backgroundColor: styleSettings.backgroundColor,
                    backgroundImage: surfaceUrl ? `url(${surfaceUrl})` : 'none',
                    backgroundRepeat: 'repeat',
                    backgroundSize: 'cover',
                    backgroundPosition: surfacePosition(styleSettings),
                    padding: pad,
                    gap,
                }}
            >
                {styleSettings.frame && (
                    <img
                        src={styleSettings.frame}
                        alt=''
                        crossOrigin='anonymous'
                        className='absolute inset-0 w-full h-full pointer-events-none'
                        style={{ zIndex: 10, objectFit: 'cover' }}
                    />
                )}
                {entry._photoPair.map(p => (
                    <FramedPhoto
                        key={p.id}
                        src={p.imageUrl}
                        fit='contain'
                        slotW={colW}
                        // Legacy pair photos (no stored aspect) get measured
                        // by FramedPhoto rather than assuming 3:4.
                        aspect={Number(p?.imgAspect) > 0 ? Number(p.imgAspect) : null}
                        maxSlotH={maxColH}
                        objectPosition={p.photoPosition || 'center'}
                        rotation={p.photoRotation || 0}
                        photoRadius={styleSettings.imageStyle?.borderRadius ?? '12px'}
                        style={{ zIndex: 5, position: 'relative' }}
                    />
                ))}
            </div>
        )
    }

    // שם האורח — honors nameFontClass (independent font for the guest name) when set; falls back
    // to the body fontClass so legacy weddings render unchanged. Built once: a design signs above or below.
    const nameBlock = (hasName || ghostName) && (
                <div
                    className={styleSettings.nameFontClass || styleSettings.fontClass}
                    style={{
                        fontSize: h(nameFontPercent(styleSettings)),
                        // fontWeight is applied numerically (300/400/500/600/700)
                        // so next/font/local picks the closest available weight
                        // file. nameFontWeight overrides; falls back to fontWeight,
                        // then to undefined (=> font's natural weight per its file).
                        fontWeight: styleSettings.nameFontWeight ?? styleSettings.fontWeight,
                        // Guest-name color is independent: nameColor wins, then
                        // fontColor (body color) as a fallback. Lets the studio
                        // give the name a distinct accent without recolouring
                        // the blessing copy.
                        color: styleSettings.nameColor ?? styleSettings.fontColor,
                        opacity: 0.85,
                        marginTop: soloLayout ? 0 : h(styleSettings.nameMarginTop ?? 1),
                        marginBottom: soloLayout ? 0 : h(styleSettings.nameMarginBottom ?? 1),
                        visibility: ghostName ? 'hidden' : undefined,
                        direction: nameDir,
                        textAlign: resolvedNameAlign,
                        maxWidth: w(styleSettings.nameMaxWidth ?? 60),
                        wordWrap: 'break-word',
                        position: 'relative',
                        zIndex: 5,
                    }}
                >
                    {entry.name || '\u00A0'}
                </div>
            )

    return (
        <div
            ref={rootRef}
            data-fit-step={squeeze}
            className={`relative flex flex-col items-center text-center box-border overflow-hidden ${
                centerBlock ? 'justify-center' : ''
            }`}
            style={{
                width: '100%',
                height: '100%',
                backgroundColor: styleSettings.backgroundColor,
                backgroundImage: surfaceUrl ? `url(${surfaceUrl})` : 'none',
                backgroundRepeat: 'repeat',
                backgroundSize: 'cover',
                backgroundPosition: surfacePosition(styleSettings),
                color: styleSettings.fontColor,
                borderRadius: w(styleSettings.borderRadius || 0),
                padding: boxPadding,
                boxSizing: 'border-box',
            }}
        >
            {/* מסגרת */}
            {styleSettings.frame && (
                <img
                    src={styleSettings.frame}
                    alt='frame'
                    className='absolute top-0 left-0 w-full h-full pointer-events-none'
                    style={{ zIndex: 10, objectFit: 'cover' }}
                />
            )}

            {!styleSettings.nameBelow && nameBlock}

            {/* תמונה — locked to 4:3 (the cropper's output aspect
                AND every other layout's slot aspect). Width comes
                from the user's preset (imageStyle.width % of page);
                height is computed so the slot is exactly 4:3. The
                photo fills the slot via objectFit: cover so EVERY
                page in the book reads as a uniform landscape entry.
                Legacy portrait uploads (pre-cropper) get a small
                centre-crop — uniformity > preserving every pixel
                of a single edge case. */}
            {hasImage && (() => {
                // On a dedicated split photo page, show the photo large so it
                // fills the page nicely (it's the only thing there). Otherwise
                // use the preset's image width. The preset's photoFrame (layer
                // 4 — mats / gold rings, see src/lib/photoFrames.js) wraps the
                // photo without changing its footprint on the page.
                const isSplitPhoto = entry?._split === 'photo'
                const baseW = styleSettings.imageStyle?.width ?? 80
                // Smart-album sizing: with a measured aspect + contain, the
                // slot follows the photo EXACTLY (no crop, no letterbox).
                // Wide pages start bigger; too-tall slots shrink to fit.
                const photoFit = styleSettings.photoFit ?? 'cover'
                const slotW = w(isSplitPhoto || entry?._photo === 'wide' ? Math.max(90, baseW) : baseW) * squeezeStep.photo
                // How tall a no-crop photo may grow. A portrait photo is
                // ~1.33× its width, which on this near-square page would
                // swallow the whole leaf — so the cap tightens as the page
                // gains content. A photo-only page gives the photo nearly
                // everything; a page that also carries a blessing keeps
                // room for the text to stay readable at its normal size.
                // (FramedPhoto derives the actual slot from the photo's
                // aspect — stored, or measured for legacy entries.)
                const maxSlotH =
                    scaledHeight *
                    (hasText ? 0.52 : hasName ? 0.72 : entry?._photo === 'tall' ? 0.86 : 0.8) *
                    squeezeStep.photo
                return (
                    <FramedPhoto
                        src={entry.imageUrl}
                        fit={photoFit}
                        slotW={slotW}
                        aspect={Number(entry?.imgAspect) > 0 ? Number(entry.imgAspect) : null}
                        maxSlotH={maxSlotH}
                        frameId={styleSettings.photoFrame}
                        frameUrl={styleSettings.photoFrameUrl}
                        frameSlice={styleSettings.photoFrameSlice}
                        frameInset={styleSettings.photoFrameInset}
                        objectPosition={entry.photoPosition || 'center'}
                        rotation={entry.photoRotation || 0}
                        photoRadius={styleSettings.imageStyle?.borderRadius ?? '12px'}
                        style={{
                            marginTop: soloLayout ? 0 : h(styleSettings.imageMarginTop ?? 2),
                            marginBottom: soloLayout ? 0 : h(styleSettings.imageMarginBottom ?? 2),
                            alignSelf:
                                styleSettings.imageAlign === 'left'
                                    ? 'flex-start'
                                    : styleSettings.imageAlign === 'right'
                                    ? 'flex-end'
                                    : 'center',
                            zIndex: 5,
                            position: 'relative',
                            // The photo box must never be squeezed by the flex column: it shrank while the photo
                            // kept its size, so a long blessing was drawn over it and the fit check above saw
                            // a page that fits. The squeeze ladder is what makes the photo smaller.
                            flexShrink: 0,
                        }}
                    />
                )
            })()}

            {/* טקסט */}
            {hasText && (
                <div
                    style={{
                        maxWidth: w(squeezeStep.wide > 1 ? Math.max(styleSettings.textMaxWidth ?? 85, Math.min(MAX_SQUEEZED_TEXT_WIDTH_PCT, (styleSettings.textMaxWidth ?? 85) * squeezeStep.wide)) : (styleSettings.textMaxWidth ?? 85)),
                        marginTop: soloLayout ? 0 : h(styleSettings.textMarginTop ?? 0),
                        direction: blessingDir,
                        textAlign: resolvedTextAlign,
                        position: 'relative',
                        zIndex: 5,
                    }}
                >
                    <p
                        className={blessingDir === 'ltr' && styleSettings.fontClassLatin ? styleSettings.fontClassLatin : styleSettings.fontClass}
                        style={{
                            fontSize: h((styleSettings.fontSizePercent ?? 3) * fontFitFactor * squeezeStep.text),
                            // See fontWeight comment on the name block above —
                            // same fallback chain. The body text uses fontWeight
                            // directly (no body-specific override field).
                            fontWeight: styleSettings.fontWeight,
                            color: styleSettings.fontColor,
                            lineHeight: styleSettings.textLineHeight ?? 1.5,
                            whiteSpace: 'pre-line',
                            wordWrap: 'break-word',
                        }}
                    >
                        {cleanText}
                    </p>
                </div>
            )}

            {styleSettings.nameBelow && hasName && styleSettings.nameRuleColor && (
                <div aria-hidden style={{ width: w(12), height: Math.max(1, h(0.25)), marginTop: h(2), flexShrink: 0, background: styleSettings.nameRuleColor, position: 'relative', zIndex: 5 }} />
            )}
            {styleSettings.nameBelow && nameBlock}
        </div>
    )
}

// Every page goes through here, so a sticker placed in the editor shows in the
// flipbook, the PDF and the print export alike. A page without stickers is
// returned exactly as before: no wrapper, no extra element.
export default function BookPageTemplate(props) {
    const split = props.entry?._split
    const stickers = pageStyleOf(props.entry)?.stickers
    // a page that has none of ITS OWN (a split entry's other half) stays unwrapped
    if (!stickers?.some(st => stickerShownOn(st, split))) return <BookPageBody {...props} />
    return (
        <div style={{ position: 'relative', width: '100%', height: '100%' }}>
            <BookPageBody {...props} />
            <StickerLayer stickers={stickers} split={split} />
        </div>
    )
}
