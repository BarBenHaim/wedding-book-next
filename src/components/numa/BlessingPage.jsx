// One blessing as a page of the book, in the screens' own drawing. The printed page is the book's design
// (lib/onboarding.buildWeddingDoc), which "לראות את הספר המעוצב" opens.

export default function BlessingPage({ entry }) {
    const words = (
        <div className='tx'><p>{entry.text}</p><b>{entry.name}</b></div>
    )
    if (!entry.imageUrl) return <div className='page nopic'>{words}</div>
    return (
        <div className='page'>
            <div className='ph' style={{ backgroundImage: `url("${entry.imageUrl}")` }} />
            {words}
        </div>
    )
}
