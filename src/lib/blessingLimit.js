// How long a blessing may be: one number for every event and every screen (30.12.2026, the owner:
// 1500 characters, with a live count while writing). The printed page fits it (lib/fontFit
// shrinks long words down to its floor). The super-admin's own session may write longer
// (ADMIN_BLESSING_MAX), and the database rule stays a little above both.

export const BLESSING_MAX_CHARS = 1500
export const ADMIN_BLESSING_MAX = 2600

// The limit for one event. An event that saved a lower or higher number before 30.12 gets the
// one limit too: the owner asked for one simple system, not a setting per event.
export function blessingLimit() {
    return BLESSING_MAX_CHARS
}
