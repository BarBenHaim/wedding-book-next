// One icon set: 24px grid, 1.75 stroke, round caps. Filled glyphs (play, pause, mark) are marked with class "f".
const s = (body, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
export const I = {
  mark: s('<path d="M12 2.8a9.2 9.2 0 1 1-8.6 5.9" class="ring"/><circle cx="12" cy="12" r="4.1" class="solid"/>', 'mk'),
  mic: s('<rect x="9" y="2.8" width="6" height="11.4" rx="3"/><path d="M5.2 11.4a6.8 6.8 0 0 0 13.6 0M12 18.2v3.2"/>'),
  headphones: s('<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.6"/><rect x="17" y="14" width="4" height="6" rx="1.6"/>'),
  speaker: s('<path d="M4 9.6v4.8h3.4L12 18.4V5.6L7.4 9.6z"/><path d="M16 9.2a4.1 4.1 0 0 1 0 5.6M18.8 6.6a8 8 0 0 1 0 10.8"/>'),
  speakerOff: s('<path d="M4 9.6v4.8h3.4L12 18.4V5.6L7.4 9.6z"/><path d="M16.2 9.6l4.6 4.8m0-4.8-4.6 4.8"/>'),
  bell: s('<path d="M6 9.2a6 6 0 1 1 12 0c0 5.8 2.4 7.3 2.4 7.3H3.6S6 15 6 9.2z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  info: s('<circle cx="12" cy="12" r="9.3"/><path d="M9.7 9.5a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1.9-1.1 1.7M12 16.8v.1"/>'),
  user: s('<circle cx="12" cy="8.4" r="3.5"/><path d="M5 20c.8-3.6 3.5-5.4 7-5.4s6.2 1.8 7 5.4"/>'),
  chev: s('<path d="M14.6 5.6 8.2 12l6.4 6.4"/>'),
  close: s('<path d="M6.2 6.2l11.6 11.6M17.8 6.2 6.2 17.8"/>'),
  plus: s('<path d="M12 5.2v13.6M5.2 12h13.6"/>'),
  check: s('<path d="M5.2 12.6l4.4 4.4 9.2-9.8"/>'),
  play: s('<path d="M8.2 5.6v12.8a.6.6 0 0 0 .9.5l10-6.4a.6.6 0 0 0 0-1L9.1 5.1a.6.6 0 0 0-.9.5z"/>', 'f'),
  pause: s('<rect x="6.4" y="5" width="4" height="14" rx="1.3"/><rect x="13.6" y="5" width="4" height="14" rx="1.3"/>', 'f'),
  share: s('<path d="M12 15V3.6M7.6 8 12 3.6 16.4 8M5.4 12.4V19a1.6 1.6 0 0 0 1.6 1.6h10A1.6 1.6 0 0 0 18.6 19v-6.6"/>'),
  warn: s('<path d="M12 4.2 21 19.6H3z"/><path d="M12 10v4.6M12 17.2v.1"/>'),
  redo: s('<path d="M4.4 12a7.6 7.6 0 0 1 13-5.4L19.8 9M19.8 4.6V9h-4.4M19.6 12a7.6 7.6 0 0 1-13 5.4L4.2 15M4.2 19.4V15h4.4"/>'),
  upload: s('<path d="M12 15.4V4M7.6 8.4 12 4l4.4 4.4M5 14.6v3.8A1.6 1.6 0 0 0 6.6 20h10.8a1.6 1.6 0 0 0 1.6-1.6v-3.8"/>'),
  out: s('<path d="M10 4.4H6.6A1.6 1.6 0 0 0 5 6v12a1.6 1.6 0 0 0 1.6 1.6H10M15 8l4 4-4 4M19 12H9.6"/>'),
  camera: s('<path d="M4.6 8h2.7l1.5-2.2h6.4L16.7 8h2.7a1.6 1.6 0 0 1 1.6 1.6v8.2a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 17.8V9.6A1.6 1.6 0 0 1 4.6 8z"/><circle cx="12" cy="13.4" r="3.4"/>'),
  sparkle: s('<path d="M12 3.6l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8zM18.6 16.6l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7z"/>'),
  agree: s('<path d="M7.4 11v9H4.4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM7.4 11l3.2-6.2a1.6 1.6 0 0 1 3 .9L13 9.4h5.3a1.8 1.8 0 0 1 1.8 2.2l-1.3 6.5a2 2 0 0 1-2 1.6H7.4"/>'),
  disagree: s('<path d="M7.4 13V4H4.4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1zM7.4 13l3.2 6.2a1.6 1.6 0 0 0 3-.9L13 14.6h5.3a1.8 1.8 0 0 0 1.8-2.2l-1.3-6.5a2 2 0 0 0-2-1.6H7.4"/>'),
  more: s('<circle cx="12" cy="12" r="8.6"/><path d="M12 8.4v7.2M8.4 12h7.2"/>'),
  ear: s('<path d="M7.5 9.6a4.6 4.6 0 1 1 9 1.3c-.5 1.6-2.2 2.4-2.8 3.9-.6 1.5.2 3.7-2.4 3.7a3 3 0 0 1-3-2.8"/><path d="M10.6 9.8a1.6 1.6 0 0 1 3.2.2"/>'),
  send: s('<path d="M12 19V5M5.6 11.4 12 5l6.4 6.4"/>'),
  list: s('<path d="M8.4 6.6h11M8.4 12h11M8.4 17.4h11"/><circle cx="4.6" cy="6.6" r=".6" class="solid"/><circle cx="4.6" cy="12" r=".6" class="solid"/><circle cx="4.6" cy="17.4" r=".6" class="solid"/>'),
  heart: s('<path d="M12 20s-7.6-4.5-7.6-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.6 2.5C19.6 15.5 12 20 12 20z"/>'),
};
export const ic = (name) => I[name] || '';
export function paintIcons(root = document) { root.querySelectorAll('[data-ic]').forEach((el) => { if (!el.firstChild) el.innerHTML = I[el.dataset.ic] || ''; }); }
