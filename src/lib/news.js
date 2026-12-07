// Testo delle novità: si scrive con **grassetto**; qui diventa HTML sicuro.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const newsHtml = text => esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
/** Testo senza simboli (per le anteprime) */
export const newsPlain = text => String(text).replace(/\*\*(.+?)\*\*/g, '$1');
