// One blessing as a page of the book, in the screens' own drawing. The printed page is the book's design
// (lib/onboarding.buildWeddingDoc), which "לראות את הספר המעוצב" opens.

const LONG = 110

export default function BlessingPage({ entry }) {
    const words = (
        <div className='tx'><p>{entry.text}</p><b>{entry.name}</b></div>
    )
    if (!entry.imageUrl) return <div className='page nopic'>{words}</div>
    // beside a photo there is room for a few lines; more than that goes under it
    const long = (entry.text || '').length > LONG || (entry.text || '').split('\n').length > 5
    return (
        <div className={long ? 'page long' : 'page'}>
            <div className='ph' style={{ backgroundImage: `url("${entry.imageUrl}")` }} />
            {words}
        </div>
    )
}
