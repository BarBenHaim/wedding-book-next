// Three small drawings for the three kinds of album, in the admin's navy and
// gold. A Hebrew book has its spine on the right, so the drawings do too.

const NAVY = '#1d1859'
const NAVY_DEEP = '#120e3d'
const GOLD = '#c9a24f'
const GOLD_LIGHT = '#ecd596'
const PAPER = '#f7f0df'
const PAPER_EDGE = '#e4d6b4'

function Emblem({ x, y, size = 1 }) {
    return (
        <g transform={`translate(${x} ${y}) scale(${size})`} fill='none' stroke={GOLD_LIGHT} strokeWidth='1.4' strokeLinecap='round'>
            <circle r='7' />
            <path d='M-3.2 0.4 L-0.9 2.8 L3.6 -2.4' />
        </g>
    )
}

function HardBook() {
    return (
        <svg viewBox='0 0 120 92' aria-hidden='true' className='w-full h-full'>
            <ellipse cx='60' cy='86' rx='38' ry='3.4' fill='#1d185922' />
            {/* the stack of pages, thin edge showing under the board */}
            <rect x='30' y='13' width='62' height='68' rx='2.4' fill={PAPER_EDGE} />
            <rect x='32' y='11' width='62' height='68' rx='2.4' fill={PAPER} />
            {/* the board, with the thick edge on the spine side */}
            <rect x='24' y='8' width='68' height='70' rx='3.4' fill={NAVY_DEEP} />
            <rect x='24' y='8' width='64' height='70' rx='3.4' fill={NAVY} />
            <rect x='84' y='8' width='8' height='70' rx='2.6' fill={NAVY_DEEP} />
            <rect x='31' y='15' width='50' height='56' rx='1.6' fill='none' stroke={GOLD} strokeWidth='1.1' />
            <Emblem x={56} y={41} size={1.15} />
            <rect x='42' y='54' width='28' height='1.6' rx='0.8' fill={GOLD} opacity='.8' />
            <rect x='47' y='58.5' width='18' height='1.4' rx='0.7' fill={GOLD} opacity='.55' />
        </svg>
    )
}

function SoftBook() {
    return (
        <svg viewBox='0 0 120 92' aria-hidden='true' className='w-full h-full'>
            <ellipse cx='60' cy='86' rx='36' ry='3' fill='#1d185918' />
            <path d='M28 10 H88 a3 3 0 0 1 3 3 V76 a3 3 0 0 1 -3 3 H44 L28 64 Z' fill={NAVY} />
            <path d='M28 64 L44 79 V66 a2 2 0 0 0 -2 -2 Z' fill={PAPER} stroke={PAPER_EDGE} strokeWidth='0.8' />
            <rect x='86' y='10' width='5' height='69' fill={NAVY_DEEP} opacity='.55' />
            <rect x='35' y='17' width='46' height='42' rx='1.6' fill='none' stroke={GOLD} strokeWidth='1' />
            <Emblem x={58} y={36} size={1.05} />
            <rect x='44' y='48' width='28' height='1.5' rx='0.7' fill={GOLD} opacity='.75' />
        </svg>
    )
}

function FlatBook() {
    return (
        <svg viewBox='0 0 120 92' aria-hidden='true' className='w-full h-full'>
            <ellipse cx='60' cy='84' rx='48' ry='3.2' fill='#1d185918' />
            <rect x='7' y='20' width='106' height='56' rx='3' fill={NAVY_DEEP} />
            <rect x='10' y='23' width='100' height='50' rx='1.6' fill={PAPER} />
            {/* one picture running across both pages, with no break at the fold */}
            <path d='M10 60 C 26 46, 38 66, 56 52 S 90 44, 110 56 V73 H10 Z' fill={GOLD} opacity='.85' />
            <path d='M10 66 C 30 58, 44 72, 62 62 S 94 58, 110 64 V73 H10 Z' fill={NAVY} opacity='.9' />
            <circle cx='83' cy='36' r='6.4' fill={GOLD_LIGHT} />
            {/* the faintest centre line */}
            <rect x='59.6' y='23' width='0.8' height='50' fill='#1d185914' />
        </svg>
    )
}

export default function BookTypeArt({ type }) {
    if (type === 'soft') return <SoftBook />
    if (type === 'flat') return <FlatBook />
    return <HardBook />
}

// The cover laid flat, to scale: what is the picture, what folds over the
// board, where the spine goes. Reads the pixel geometry from printSpec().
export function CoverDiagram({ spec }) {
    const { geometry: g, foldPx, spineBox } = spec
    const W = g.width
    const H = g.height
    const folds = spec.type.id !== 'soft'
    return (
        <svg viewBox={`0 0 ${W} ${H}`} role='img' aria-label='תרשים הכריכה' className='w-full h-auto block' style={{ borderRadius: 6 }}>
            <rect width={W} height={H} fill='#efe6d0' />
            {folds && (
                <>
                    <rect width={W} height={foldPx} fill='#a89378' opacity='.28' />
                    <rect y={H - foldPx} width={W} height={foldPx} fill='#a89378' opacity='.28' />
                    <rect width={foldPx} height={H} fill='#a89378' opacity='.28' />
                    <rect x={W - foldPx} width={foldPx} height={H} fill='#a89378' opacity='.28' />
                </>
            )}
            <rect x={g.leftX} y={g.face.top} width={g.face.width} height={g.face.height} fill={NAVY} />
            <rect x={g.rightX} y={g.face.top} width={g.face.width} height={g.face.height} fill={NAVY_DEEP} />
            <rect x={g.spine.x} y='0' width={g.spine.width} height={H} fill={GOLD} opacity='.4' />
            {spineBox && <rect x={spineBox.x} y='0' width={spineBox.width} height={H} fill={GOLD} />}
            <rect x={g.leftX + g.face.width * 0.16} y={g.face.top + g.face.height * 0.16} width={g.face.width * 0.68} height={g.face.height * 0.68} fill='none' stroke={GOLD_LIGHT} strokeWidth={W / 260} />
        </svg>
    )
}
