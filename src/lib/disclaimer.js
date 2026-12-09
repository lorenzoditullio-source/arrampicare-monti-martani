// Avvertenze sulla responsabilità: riga breve in ogni scheda e pagina «Avvertenze».
// I testi si cambiano dall'editor (Personalizza la guida → Avvertenze); vuoti = testi predefiniti.

export const DEFAULT_DISCLAIMER_SHORT =
  'Attività a rischio: verifica sul posto, le informazioni possono non essere aggiornate. Rispetta proprietà e divieti.';

export const DEFAULT_DISCLAIMER = `**L'arrampicata è un'attività a rischio**, anche mortale. Chi la pratica lo fa sotto la propria responsabilità, con preparazione, esperienza e materiale adeguati, valutando ogni volta condizioni, meteo e le proprie capacità.

**Le informazioni possono non essere aggiornate o contenere errori.** Chiodi, soste, cordini e sentieri cambiano nel tempo, la roccia può staccarsi e i gradi sono indicativi. Controlla sempre sul posto quello che trovi e, nel dubbio, rinuncia.

**L'accesso alle pareti dipende dai proprietari dei terreni** e da eventuali divieti di enti, parchi o comuni, anche temporanei (per esempio per la nidificazione). Rispettali anche quando la guida non li riporta: parcheggia senza intralciare, resta sui sentieri, non lasciare rifiuti.

**Chi ha scritto e cura la guida non si assume responsabilità** per incidenti, danni o inesattezze derivanti dal suo uso. Se trovi un errore o un pericolo, segnalalo: aiuti chi verrà dopo di te.`;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Testo con **grassetto** e *corsivo* → HTML sicuro */
export function inlineMarkup(s) {
  return esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

/** Testi delle avvertenze della guida: { short, paragraphs } */
export function disclaimerOf(guide = {}) {
  const short = (guide.disclaimerShort || '').trim() || DEFAULT_DISCLAIMER_SHORT;
  const long = (guide.disclaimer || '').trim() || DEFAULT_DISCLAIMER;
  return { short, paragraphs: long.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean) };
}
