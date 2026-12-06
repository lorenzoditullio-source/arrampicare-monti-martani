// Accesso e salvataggi: scelte che non dipendono dall'interfaccia (provate nei test).

/**
 * Fra il file di accesso pubblicato e la copia sul dispositivo, quello da usare.
 * Dopo un cambio di password (o una nuova configurazione) la copia locale porta «replaces»:
 * il file pubblicato che sostituisce. Finché il sito serve ancora quel file (la pubblicazione
 * richiede minuti) vale la copia locale; appena il file pubblicato è un altro (quello nuovo,
 * o uno cambiato da un altro dispositivo) vale il pubblicato. Nessun confronto di date:
 * gli orologi dei dispositivi possono sbagliare.
 */
export function newerAccess(published, local) {
  if (!published) return local || null;
  if (!local) return published;
  if (local.repository && published.repository && local.repository !== published.repository) return published;
  return local.replaces && local.replaces === published.data ? local : published;
}

/** Copia da tenere sul dispositivo per un nuovo file di accesso che sostituisce «previous».
 *  Se anche «previous» non era ancora pubblicato (due cambi di fila), il sito serve ancora
 *  il file di prima: si sostituisce quello. */
export function localAccessCopy(blob, previous) {
  const { replaces: _, ...clean } = blob;
  const target = previous?.replaces || previous?.data;
  return target && target !== clean.data ? { ...clean, replaces: target } : clean;
}

/** SHA dei file dopo un salvataggio, quando l'elenco aggiornato da GitHub non è arrivato:
 *  quelli appena scritti (written: path → sha, null se cancellato). */
export function shasAfterCommit(shas, written) {
  const next = new Map(shas);
  for (const [path, sha] of written) sha ? next.set(path, sha) : next.delete(path);
  return next;
}
