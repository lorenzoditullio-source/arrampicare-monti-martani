// Accesso e salvataggi: scelte che non dipendono dall'interfaccia (provate nei test).

/**
 * Fra il file di accesso pubblicato e la copia sul dispositivo, quello da usare.
 * Dopo un cambio di password (o una nuova configurazione) la copia locale porta «replaces»:
 * il file pubblicato che sostituisce. Finché il sito serve ancora quel file (la pubblicazione
 * richiede minuti) vale la copia locale; appena il file pubblicato è un altro (quello nuovo,
 * o uno cambiato da un altro dispositivo) vale il pubblicato.
 * Una copia senza «replaces» (salvata da versioni precedenti dell'editor, o creata quando
 * il file pubblicato non si riusciva a leggere) si confronta con la data di creazione.
 * Una copia di un'altra guida (stesso indirizzo, altro repository) non vale mai.
 */
export function newerAccess(published, local, repository) {
  const otherGuide = blob => !!(blob?.repository && repository && blob.repository !== repository);
  if (otherGuide(local)) local = null;
  if (!published) return local || null;
  if (!local) return published;
  if (local.repository && published.repository && local.repository !== published.repository) return published;
  if (local.replaces) return local.replaces === published.data ? local : published;
  if (local.data === published.data) return published;
  const t = blob => Date.parse(blob.createdAt || '') || 0;
  return t(local) > t(published) ? local : published;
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
