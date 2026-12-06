// Accesso e salvataggi: scelte che non dipendono dall'interfaccia (provate nei test).

/** Fra il file di accesso pubblicato e la copia sul dispositivo, il più recente (dopo un
 *  cambio di password la copia locale è nuova, mentre la pubblicazione richiede minuti). */
export function newerAccess(published, local) {
  if (!published) return local || null;
  if (!local) return published;
  if (local.repository && published.repository && local.repository !== published.repository) return published;
  const t = b => Date.parse(b.createdAt || '') || 0;
  return t(local) > t(published) ? local : published;
}

/** SHA dei file dopo un salvataggio, quando l'elenco aggiornato da GitHub non è arrivato:
 *  quelli appena scritti (written: path → sha, null se cancellato). */
export function shasAfterCommit(shas, written) {
  const next = new Map(shas);
  for (const [path, sha] of written) sha ? next.set(path, sha) : next.delete(path);
  return next;
}
