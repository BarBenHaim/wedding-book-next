// The name written on a design thumbnail: the event's own, so a bar mitzvah book is not shown as "Yael and Yoav".
export function previewName(w) {
    if (!w) return 'שם האירוע'
    const a = (w.brideNameHe || w.brideName || '').trim()
    const b = (w.groomNameHe || w.groomName || '').trim()
    if (a && b) return `${a} ו${b}`
    return (w.celebrantNameHe || w.celebrantName || a || b || '').trim() || 'שם האירוע'
}
